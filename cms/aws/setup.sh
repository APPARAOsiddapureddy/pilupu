# Pilupu: makes the S3 bucket for the songs and a key for the CMS. Safe to run again.
set -u
export AWS_PAGER=""
say() { printf '\n%s\n' "$*"; }
stop() { say "STOPPED: $*"; exit 1; }
aws sts get-caller-identity >/dev/null 2>&1 || stop "AWS does not know who you are. Close CloudShell, sign in again and paste once more."
USER_NAME=pilupu-cms; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT

say "1 of 5  Bucket"
B=$(aws s3api list-buckets --query "Buckets[?starts_with(Name,'pilupu-songs-')].Name | [0]" --output text)
if [ -z "$B" ] || [ "$B" = None ]; then
  B=pilupu-songs-$(od -An -N4 -tx1 /dev/urandom | tr -d ' \n'); R=ap-south-1
  if ! aws s3api create-bucket --bucket "$B" --region "$R" --create-bucket-configuration LocationConstraint="$R" >/dev/null 2>"$T/e"; then
    R=${AWS_REGION:-us-east-1}
    if [ "$R" = us-east-1 ]; then aws s3api create-bucket --bucket "$B" --region "$R" >/dev/null 2>"$T/e"; else aws s3api create-bucket --bucket "$B" --region "$R" --create-bucket-configuration LocationConstraint="$R" >/dev/null 2>"$T/e"; fi || stop "The bucket could not be made. $(cat "$T/e")"
  fi
else
  R=$(aws s3api get-bucket-location --bucket "$B" --query LocationConstraint --output text); [ "$R" = None ] && R=us-east-1
fi
echo "$B in $R"

say "2 of 5  Rules: phones can read songs, the list and assets, nothing else"
aws s3api put-bucket-versioning --bucket "$B" --region "$R" --versioning-configuration Status=Enabled || stop "Could not turn on versioning."
aws s3api put-bucket-lifecycle-configuration --bucket "$B" --region "$R" --lifecycle-configuration '{"Rules":[{"ID":"old-copies","Status":"Enabled","Filter":{"Prefix":""},"NoncurrentVersionExpiration":{"NoncurrentDays":30},"AbortIncompleteMultipartUpload":{"DaysAfterInitiation":7}}]}' >/dev/null || stop "Could not set the clean-up rule."
aws s3api put-public-access-block --bucket "$B" --region "$R" --public-access-block-configuration BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=false,RestrictPublicBuckets=false || stop "Could not set public access."
cat > "$T/policy.json" <<X
{"Version":"2012-10-17","Statement":[{"Sid":"PhonesReadSongsCatalogAndAssets","Effect":"Allow","Principal":"*","Action":"s3:GetObject","Resource":["arn:aws:s3:::$B/songs/*","arn:aws:s3:::$B/catalog/*","arn:aws:s3:::$B/assets/*"]}]}
X
N=0; until aws s3api put-bucket-policy --bucket "$B" --region "$R" --policy "file://$T/policy.json" 2>"$T/e"; do
  N=$((N+1)); [ $N -ge 5 ] && stop "This AWS account does not allow public files. In S3, open 'Block Public Access settings for this account', turn off the last two boxes, then paste this again. AWS said: $(cat "$T/e")"; sleep 4
done
cat > "$T/cors.json" <<'X'
{"CORSRules":[{"AllowedOrigins":["http://localhost:8080","https://*.vercel.app"],"AllowedMethods":["PUT","GET","HEAD"],"AllowedHeaders":["*"],"ExposeHeaders":["ETag"],"MaxAgeSeconds":3600}]}
X
aws s3api put-bucket-cors --bucket "$B" --region "$R" --cors-configuration "file://$T/cors.json" || stop "Could not allow uploads from the CMS page."
echo done

say "3 of 5  A key that can only use this bucket"
aws iam get-user --user-name $USER_NAME >/dev/null 2>&1 || aws iam create-user --user-name $USER_NAME >/dev/null || stop "Could not make the CMS user."
cat > "$T/iam.json" <<X
{"Version":"2012-10-17","Statement":[{"Effect":"Allow","Action":["s3:PutObject","s3:GetObject","s3:DeleteObject"],"Resource":["arn:aws:s3:::$B/songs/*","arn:aws:s3:::$B/catalog/*","arn:aws:s3:::$B/assets/*","arn:aws:s3:::$B/backups/*"]},{"Effect":"Allow","Action":"s3:ListBucket","Resource":"arn:aws:s3:::$B"}]}
X
aws iam put-user-policy --user-name $USER_NAME --policy-name pilupu-bucket --policy-document "file://$T/iam.json" || stop "Could not set what the CMS user may do."
K=$(aws iam list-access-keys --user-name $USER_NAME --query 'length(AccessKeyMetadata)' --output text)
[ "$K" -ge 2 ] && stop "The user $USER_NAME already has two keys. In IAM > Users > $USER_NAME > Security credentials, delete the one you do not use, then paste this again."
set -- $(aws iam create-access-key --user-name $USER_NAME --query 'AccessKey.[AccessKeyId,SecretAccessKey]' --output text); [ $# -eq 2 ] || stop "Could not make the key."
ID=$1; KEY=$2; echo done

say "4 of 5  Testing it (a new key needs up to a minute)"
asCms() { AWS_ACCESS_KEY_ID="$ID" AWS_SECRET_ACCESS_KEY="$KEY" AWS_SESSION_TOKEN="" AWS_CONTAINER_CREDENTIALS_FULL_URI="" aws "$@"; }
echo ok > "$T/t"; N=0
until asCms s3api put-object --bucket "$B" --region "$R" --key catalog/setup-test.txt --body "$T/t" >/dev/null 2>"$T/e" && asCms s3api put-object --bucket "$B" --region "$R" --key backups/setup-test.txt --body "$T/t" >/dev/null 2>"$T/e"; do N=$((N+1)); [ $N -ge 24 ] && stop "The new key does not work yet. Wait five minutes and paste this again. AWS said: $(cat "$T/e")"; printf .; sleep 5; done
WEB=${AWS_ENDPOINT_URL:+$AWS_ENDPOINT_URL/$B}; WEB=${WEB:-https://$B.s3.$R.amazonaws.com}
code() { curl -s -o /dev/null -w '%{http_code}' "$WEB/$1"; }
N=0; until [ "$(code catalog/setup-test.txt)" = 200 ]; do N=$((N+1)); [ $N -ge 12 ] && stop "Phones cannot read the songs folder yet. Paste this again in a few minutes."; printf .; sleep 5; done
[ "$(code backups/setup-test.txt)" = 200 ] && stop "The backups folder is public, which is not safe. Do not go on; ask Claude."
for x in catalog backups; do asCms s3api delete-object --bucket "$B" --region "$R" --key $x/setup-test.txt >/dev/null; done
echo "CMS can save, phones can read songs, backups are private."

say "5 of 5  Cost alert"
A=$(aws sts get-caller-identity --query Account --output text)
if aws budgets describe-budget --account-id "$A" --budget-name pilupu-monthly >/dev/null 2>&1; then echo "already there"; else
  printf 'Email for an alert when AWS passes 5 dollars in a month (Enter to skip): '; read -r MAIL
  case "$MAIL" in *@*.*) aws budgets create-budget --account-id "$A" --budget '{"BudgetName":"pilupu-monthly","BudgetLimit":{"Amount":"5","Unit":"USD"},"TimeUnit":"MONTHLY","BudgetType":"COST"}' --notifications-with-subscribers "[{\"Notification\":{\"NotificationType\":\"ACTUAL\",\"ComparisonOperator\":\"GREATER_THAN\",\"Threshold\":100,\"ThresholdType\":\"PERCENTAGE\"},\"Subscribers\":[{\"SubscriptionType\":\"EMAIL\",\"Address\":\"$MAIL\"}]}]" >/dev/null 2>&1 && echo "alert set" || echo "The alert could not be set. You can add one later under Billing > Budgets." ;; *) echo skipped ;; esac
fi

CODE=PILUPU1-$(printf '%s\n%s\n%s\n%s' "$B" "$R" "$ID" "$KEY" | base64 | tr -d '\n')
say "S3 IS READY. Copy the whole line below. In Vercel, add it to the CMS project as S3_CODE and deploy again. (Running the CMS on your Mac? Paste it in the Pilupu window.)"
echo "It works like a password: do not send it to anyone, and not to Claude."
printf '\n%s\n\n' "$CODE"
