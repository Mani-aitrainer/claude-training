#!/usr/bin/env bash
# Hosts ShopWave as a public S3 static website.
# Usage: bash infra/deploy-s3.sh <globally-unique-bucket-name>
#   e.g. AWS_PROFILE=training bash infra/deploy-s3.sh shopwave-demo-mani-2026
# Safe to rerun: it only syncs changed files.
set -euo pipefail
export MSYS_NO_PATHCONV=1
export AWS_PAGER=""

BUCKET="${1:?Usage: deploy-s3.sh <globally-unique-bucket-name>}"
REGION="${AWS_REGION:-ap-southeast-2}"
ROOT="$(cd "$(dirname "$0")/.." && (pwd -W 2>/dev/null || pwd))"   # Windows path for aws.exe in Git Bash

aws_() { aws --region "$REGION" "$@" | tr -d '\r'; }

echo "▶ Bucket s3://$BUCKET ($REGION)"
if aws_ s3api head-bucket --bucket "$BUCKET" 2>/dev/null; then
  echo "  already exists"
else
  if [ "$REGION" = "us-east-1" ]; then
    aws_ s3api create-bucket --bucket "$BUCKET"
  else
    aws_ s3api create-bucket --bucket "$BUCKET" --create-bucket-configuration "LocationConstraint=$REGION"
  fi
  echo "  created"
fi

echo "▶ Allowing public website reads (training demo only)"
aws_ s3api put-public-access-block --bucket "$BUCKET" --public-access-block-configuration \
  "BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=false,RestrictPublicBuckets=false"
aws_ s3api put-bucket-policy --bucket "$BUCKET" --policy "{
  \"Version\": \"2012-10-17\",
  \"Statement\": [{
    \"Sid\": \"PublicReadWebsite\",
    \"Effect\": \"Allow\",
    \"Principal\": \"*\",
    \"Action\": \"s3:GetObject\",
    \"Resource\": \"arn:aws:s3:::$BUCKET/*\"
  }]
}"
aws_ s3 website "s3://$BUCKET" --index-document index.html --error-document index.html

echo "▶ Uploading site"
aws_ s3 sync "$ROOT" "s3://$BUCKET" --delete \
  --exclude "*" \
  --include "index.html" --include "css/*" --include "js/*" \
  --cache-control "no-cache"

if [ "$REGION" = "us-east-1" ]; then HOST="s3-website-us-east-1.amazonaws.com"; else HOST="s3-website.$REGION.amazonaws.com"; fi
echo
echo "✅ Live at: http://$BUCKET.$HOST"
