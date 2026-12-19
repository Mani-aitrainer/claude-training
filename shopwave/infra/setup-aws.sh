#!/usr/bin/env bash
# Creates everything ShopWave needs to send browser logs to CloudWatch:
#   1. CloudWatch log group  (shopwave-web, 7-day retention)
#   2. Cognito identity pool (unauthenticated guests allowed)
#   3. IAM role for guests: may ONLY create streams + put events in that one log group
#   4. Writes region + identityPoolId into js/config.js
#
# Usage (Git Bash / macOS / Linux, AWS CLI v2 configured):
#   AWS_PROFILE=training AWS_REGION=ap-southeast-2 bash infra/setup-aws.sh
# Safe to run twice: existing resources are reused.
set -euo pipefail
export MSYS_NO_PATHCONV=1          # stop Git Bash rewriting ARNs / paths
export AWS_PAGER=""

REGION="${AWS_REGION:-ap-southeast-2}"
LOG_GROUP="${LOG_GROUP:-shopwave-web}"
POOL_NAME="shopwave_web_logs"
ROLE_NAME="shopwave-web-logs-guest"
HERE="$(cd "$(dirname "$0")" && pwd)"
CONFIG="$HERE/../js/config.js"

aws_() { aws --region "$REGION" "$@" | tr -d '\r'; }

echo "▶ Checking AWS identity…"
ACCOUNT_ID="$(aws_ sts get-caller-identity --query Account --output text)"
echo "  account $ACCOUNT_ID, region $REGION"

echo "▶ Log group $LOG_GROUP"
if aws_ logs describe-log-groups --log-group-name-prefix "$LOG_GROUP" \
     --query "logGroups[?logGroupName=='$LOG_GROUP'] | length(@)" --output text | grep -q '^1$'; then
  echo "  already exists"
else
  aws_ logs create-log-group --log-group-name "$LOG_GROUP"
  echo "  created"
fi
aws_ logs put-retention-policy --log-group-name "$LOG_GROUP" --retention-in-days 7

echo "▶ Cognito identity pool $POOL_NAME"
POOL_ID="$(aws_ cognito-identity list-identity-pools --max-results 60 \
  --query "IdentityPools[?IdentityPoolName=='$POOL_NAME'].IdentityPoolId | [0]" --output text)"
if [ "$POOL_ID" = "None" ] || [ -z "$POOL_ID" ]; then
  POOL_ID="$(aws_ cognito-identity create-identity-pool \
    --identity-pool-name "$POOL_NAME" \
    --allow-unauthenticated-identities \
    --query IdentityPoolId --output text)"
  echo "  created $POOL_ID"
else
  echo "  already exists $POOL_ID"
fi

echo "▶ IAM role $ROLE_NAME"
TRUST_POLICY=$(cat <<JSON
{
  "Version": "2012-10-17",
  "Statement": [{
    "Effect": "Allow",
    "Principal": { "Federated": "cognito-identity.amazonaws.com" },
    "Action": "sts:AssumeRoleWithWebIdentity",
    "Condition": {
      "StringEquals": { "cognito-identity.amazonaws.com:aud": "$POOL_ID" },
      "ForAnyValue:StringLike": { "cognito-identity.amazonaws.com:amr": "unauthenticated" }
    }
  }]
}
JSON
)
LOGS_POLICY=$(cat <<JSON
{
  "Version": "2012-10-17",
  "Statement": [{
    "Sid": "WriteShopWaveBrowserLogsOnly",
    "Effect": "Allow",
    "Action": ["logs:CreateLogStream", "logs:PutLogEvents"],
    "Resource": "arn:aws:logs:$REGION:$ACCOUNT_ID:log-group:$LOG_GROUP:*"
  }]
}
JSON
)

if ROLE_ARN="$(aws_ iam get-role --role-name "$ROLE_NAME" --query Role.Arn --output text 2>/dev/null)"; then
  aws_ iam update-assume-role-policy --role-name "$ROLE_NAME" --policy-document "$TRUST_POLICY"
  echo "  already exists, trust policy refreshed"
else
  ROLE_ARN="$(aws_ iam create-role --role-name "$ROLE_NAME" \
    --description "ShopWave browser guests: write logs to $LOG_GROUP only" \
    --assume-role-policy-document "$TRUST_POLICY" --query Role.Arn --output text)"
  echo "  created $ROLE_ARN"
fi
aws_ iam put-role-policy --role-name "$ROLE_NAME" --policy-name shopwave-write-logs --policy-document "$LOGS_POLICY"

echo "▶ Attaching role to identity pool"
# A brand-new IAM role can take a few seconds to become usable.
for i in 1 2 3 4 5; do
  if aws_ cognito-identity set-identity-pool-roles --identity-pool-id "$POOL_ID" \
       --roles "unauthenticated=$ROLE_ARN" 2>/dev/null; then break; fi
  echo "  waiting for IAM ($i)…"; sleep 5
done

echo "▶ Writing js/config.js"
sed -i.bak \
  -e "s|^\(  region: \)\".*\"|\1\"$REGION\"|" \
  -e "s|^\(  identityPoolId: \)\".*\"|\1\"$POOL_ID\"|" \
  -e "s|^\(  logGroupName: \)\".*\"|\1\"$LOG_GROUP\"|" \
  "$CONFIG"
rm -f "$CONFIG.bak"
grep -E 'region|identityPoolId|logGroupName' "$CONFIG"

cat <<DONE

✅ Done. Next:
   1. Serve the app locally:  python -m http.server 8080   (from the shopwave folder)
   2. Open http://localhost:8080 . The footer chip should say "Logs → CloudWatch".
   3. Watch the logs:         aws logs tail $LOG_GROUP --follow --region $REGION
   4. Host it (HTTPS):        bash infra/deploy-cloudfront.sh <globally-unique-bucket-name>
DONE
