#!/usr/bin/env bash
# Hosts ShopWave on HTTPS: a PRIVATE S3 bucket served through CloudFront (Origin Access Control).
# HTTPS matters: the CloudWatch logger needs WebCrypto (crypto.subtle), which browsers only
# expose on secure origins. The plain S3 website endpoint (deploy-s3.sh) is HTTP only, so logs
# would stay local there.
#
# Usage: AWS_REGION=ap-southeast-2 bash infra/deploy-cloudfront.sh <globally-unique-bucket-name>
# Safe to rerun: reuses the bucket/OAC/distribution, syncs changed files, invalidates the cache.
set -euo pipefail
export MSYS_NO_PATHCONV=1
export AWS_PAGER=""

BUCKET="${1:?Usage: deploy-cloudfront.sh <globally-unique-bucket-name>}"
REGION="${AWS_REGION:-ap-southeast-2}"
# pwd -W gives a Windows path (D:/...) in Git Bash; aws.exe can't read /d/... with MSYS_NO_PATHCONV=1
ROOT="$(cd "$(dirname "$0")/.." && (pwd -W 2>/dev/null || pwd))"
OAC_NAME="$BUCKET-oac"
COMMENT="ShopWave $BUCKET"
CACHING_OPTIMIZED="658327ea-f89d-4fab-a63d-7e88639e58f6"   # AWS managed cache policy

aws_() { aws --region "$REGION" "$@" | tr -d '\r'; }
cf_()  { aws cloudfront "$@" | tr -d '\r'; }               # CloudFront is global

ACCOUNT_ID="$(aws_ sts get-caller-identity --query Account --output text)"
echo "▶ Account $ACCOUNT_ID, region $REGION"

# ---------- 1. Private bucket ----------
echo "▶ Bucket s3://$BUCKET"
if aws_ s3api head-bucket --bucket "$BUCKET" >/dev/null 2>&1; then
  echo "  already exists"
else
  if [ "$REGION" = "us-east-1" ]; then
    aws_ s3api create-bucket --bucket "$BUCKET" >/dev/null
  else
    aws_ s3api create-bucket --bucket "$BUCKET" \
      --create-bucket-configuration "LocationConstraint=$REGION" >/dev/null
  fi
  echo "  created"
fi
aws_ s3api put-public-access-block --bucket "$BUCKET" --public-access-block-configuration \
  "BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true"

# ---------- 2. Upload site ----------
echo "▶ Uploading site"
aws_ s3 sync "$ROOT" "s3://$BUCKET" --delete \
  --exclude "*" \
  --include "index.html" --include "css/*" --include "js/*" \
  --cache-control "no-cache"

# ---------- 3. Origin Access Control ----------
echo "▶ Origin Access Control $OAC_NAME"
OAC_ID="$(cf_ list-origin-access-controls \
  --query "OriginAccessControlList.Items[?Name=='$OAC_NAME'].Id | [0]" --output text)"
if [ "$OAC_ID" = "None" ] || [ -z "$OAC_ID" ]; then
  OAC_ID="$(cf_ create-origin-access-control --origin-access-control-config \
    "Name=$OAC_NAME,Description=ShopWave S3 access,SigningProtocol=sigv4,SigningBehavior=always,OriginAccessControlOriginType=s3" \
    --query OriginAccessControl.Id --output text)"
  echo "  created $OAC_ID"
else
  echo "  already exists $OAC_ID"
fi

# ---------- 4. CloudFront distribution ----------
echo "▶ CloudFront distribution"
DIST_ID="$(cf_ list-distributions \
  --query "DistributionList.Items[?Comment=='$COMMENT'].Id | [0]" --output text)"
if [ "$DIST_ID" = "None" ] || [ -z "$DIST_ID" ]; then
  ORIGIN_DOMAIN="$BUCKET.s3.$REGION.amazonaws.com"
  DIST_CONFIG=$(cat <<JSON
{
  "CallerReference": "shopwave-$(date +%s)",
  "Comment": "$COMMENT",
  "Enabled": true,
  "DefaultRootObject": "index.html",
  "HttpVersion": "http2and3",
  "Origins": {
    "Quantity": 1,
    "Items": [{
      "Id": "s3-$BUCKET",
      "DomainName": "$ORIGIN_DOMAIN",
      "S3OriginConfig": { "OriginAccessIdentity": "" },
      "OriginAccessControlId": "$OAC_ID"
    }]
  },
  "DefaultCacheBehavior": {
    "TargetOriginId": "s3-$BUCKET",
    "ViewerProtocolPolicy": "redirect-to-https",
    "CachePolicyId": "$CACHING_OPTIMIZED",
    "Compress": true,
    "AllowedMethods": { "Quantity": 2, "Items": ["GET", "HEAD"] }
  }
}
JSON
)
  DIST_ID="$(cf_ create-distribution --distribution-config "$DIST_CONFIG" \
    --query Distribution.Id --output text)"
  echo "  created $DIST_ID"
else
  echo "  already exists $DIST_ID"
  INV_ID="$(cf_ create-invalidation --distribution-id "$DIST_ID" --paths "/*" \
    --query Invalidation.Id --output text)"
  echo "  cache invalidated ($INV_ID)"
fi
DOMAIN="$(cf_ get-distribution --id "$DIST_ID" --query Distribution.DomainName --output text)"

# ---------- 5. Bucket policy: only this distribution may read ----------
echo "▶ Bucket policy (CloudFront-only reads)"
aws_ s3api put-bucket-policy --bucket "$BUCKET" --policy "{
  \"Version\": \"2012-10-17\",
  \"Statement\": [{
    \"Sid\": \"AllowCloudFrontRead\",
    \"Effect\": \"Allow\",
    \"Principal\": { \"Service\": \"cloudfront.amazonaws.com\" },
    \"Action\": \"s3:GetObject\",
    \"Resource\": \"arn:aws:s3:::$BUCKET/*\",
    \"Condition\": { \"StringEquals\": {
      \"AWS:SourceArn\": \"arn:aws:cloudfront::$ACCOUNT_ID:distribution/$DIST_ID\" } }
  }]
}"

echo
echo "✅ Live at: https://$DOMAIN   (a new distribution takes ~5 minutes to finish deploying)"
echo "   Status:  aws cloudfront get-distribution --id $DIST_ID --query Distribution.Status"
echo "   Logs:    aws logs tail shopwave-web --follow --region $REGION"
