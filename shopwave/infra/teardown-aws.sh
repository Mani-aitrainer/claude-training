#!/usr/bin/env bash
# Removes everything setup-aws.sh, deploy-s3.sh and deploy-cloudfront.sh created.
# Usage: bash infra/teardown-aws.sh [bucket-name]
set -euo pipefail
export MSYS_NO_PATHCONV=1
export AWS_PAGER=""

REGION="${AWS_REGION:-ap-southeast-2}"
LOG_GROUP="${LOG_GROUP:-shopwave-web}"
POOL_NAME="shopwave_web_logs"
ROLE_NAME="shopwave-web-logs-guest"
BUCKET="${1:-}"

aws_() { aws --region "$REGION" "$@" | tr -d '\r'; }

if [ -n "$BUCKET" ]; then
  # CloudFront (from deploy-cloudfront.sh): must be disabled and fully deployed before deletion.
  DIST_ID="$(aws cloudfront list-distributions \
    --query "DistributionList.Items[?Comment=='ShopWave $BUCKET'].Id | [0]" --output text | tr -d '\r')"
  if [ "$DIST_ID" != "None" ] && [ -n "$DIST_ID" ]; then
    echo "▶ Disabling CloudFront distribution $DIST_ID (takes a few minutes)"
    TMP="$(mktemp)"
    aws cloudfront get-distribution-config --id "$DIST_ID" --output json | tr -d '\r' > "$TMP"
    ETAG="$(node -e 'const j=require(process.argv[1]);process.stdout.write(j.ETag)' "$(cygpath -w "$TMP" 2>/dev/null || echo "$TMP")")"
    CFG="$(node -e 'const j=require(process.argv[1]);j.DistributionConfig.Enabled=false;process.stdout.write(JSON.stringify(j.DistributionConfig))' "$(cygpath -w "$TMP" 2>/dev/null || echo "$TMP")")"
    rm -f "$TMP"
    ETAG="$(aws cloudfront update-distribution --id "$DIST_ID" --if-match "$ETAG" \
      --distribution-config "$CFG" --query ETag --output text | tr -d '\r')"
    aws cloudfront wait distribution-deployed --id "$DIST_ID"
    echo "▶ Deleting CloudFront distribution $DIST_ID"
    aws cloudfront delete-distribution --id "$DIST_ID" --if-match "$ETAG"
  fi
  OAC_ID="$(aws cloudfront list-origin-access-controls \
    --query "OriginAccessControlList.Items[?Name=='$BUCKET-oac'].Id | [0]" --output text | tr -d '\r')"
  if [ "$OAC_ID" != "None" ] && [ -n "$OAC_ID" ]; then
    echo "▶ Deleting Origin Access Control $OAC_ID"
    OAC_ETAG="$(aws cloudfront get-origin-access-control --id "$OAC_ID" --query ETag --output text | tr -d '\r')"
    aws cloudfront delete-origin-access-control --id "$OAC_ID" --if-match "$OAC_ETAG" || true
  fi

  echo "▶ Deleting bucket s3://$BUCKET"
  aws_ s3 rb "s3://$BUCKET" --force || true
fi

echo "▶ Deleting identity pool $POOL_NAME"
POOL_ID="$(aws_ cognito-identity list-identity-pools --max-results 60 \
  --query "IdentityPools[?IdentityPoolName=='$POOL_NAME'].IdentityPoolId | [0]" --output text)"
[ "$POOL_ID" != "None" ] && aws_ cognito-identity delete-identity-pool --identity-pool-id "$POOL_ID" || true

echo "▶ Deleting IAM role $ROLE_NAME"
aws_ iam delete-role-policy --role-name "$ROLE_NAME" --policy-name shopwave-write-logs 2>/dev/null || true
aws_ iam delete-role --role-name "$ROLE_NAME" 2>/dev/null || true

echo "▶ Deleting log group $LOG_GROUP"
aws_ logs delete-log-group --log-group-name "$LOG_GROUP" 2>/dev/null || true

echo "✅ Teardown complete. Reset js/config.js identityPoolId to \"\" for local mode."
