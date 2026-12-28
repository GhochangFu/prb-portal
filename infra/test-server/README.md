# The portal on 1 AWS test server

For the function tests and the demonstration to the Board, with invented candidates only (R1-140).
Production is different: see [the AWS plan](../../docs/deployment/aws-production-deployment.md).

One EC2 server runs all services with Docker Compose. PostgreSQL and Redis run on the same server and
have no public port. The files of the candidates go to a private S3 bucket. No real SMS and no real
e-mail goes out: each candidate types 1 fixed OTP (README of the repository, "The fixed code of a test
server").

## What the AWS team prepares

1. **Server:** x86 (`uname -m` gives `x86_64`), 2 processors, 8 GB of memory, 100 GB disk, Ubuntu LTS,
   with Docker Engine and the Compose plugin, and 4 GB of swap space.
2. **1 Elastic IP** and **2 web names** that point to it: 1 for the portal, 1 for the console. The name
   of the portal must have the word `test` or `demo` between dots or hyphens, for example
   `test.prb.example`. With another name the fixed OTP is refused.
3. **Firewall (security group), incoming:** port 80 from all addresses (only for the HTTPS certificate
   and the redirect); port 443 only from the known addresses (company office, place of the
   demonstration); port 22 only from the persons who install, or no port 22 with SSM Session Manager.
4. **Files bucket** in `ap-south-1`: all public access blocked, default encryption SSE-S3
   (AES256, no own KMS key), and this CORS rule
   with the 2 real web names:

   ```json
   [
     {
       "AllowedOrigins": ["https://<portal name>", "https://<console name>"],
       "AllowedMethods": ["PUT", "GET"],
       "AllowedHeaders": ["content-type", "x-amz-checksum-sha256"],
       "MaxAgeSeconds": 3000
     }
   ]
   ```

5. **Audit bucket** in `ap-south-1`: all public access blocked, Object Lock on (this also turns on
   versioning), no default retention.
6. **IAM role** on the server, with no access key:

   ```json
   {
     "Version": "2012-10-17",
     "Statement": [
       {
         "Effect": "Allow",
         "Action": ["s3:GetObject", "s3:PutObject"],
         "Resource": "arn:aws:s3:::<files bucket>/*"
       },
       {
         "Effect": "Allow",
         "Action": "s3:ListBucket",
         "Resource": "arn:aws:s3:::<files bucket>"
       },
       {
         "Effect": "Allow",
         "Action": ["s3:PutObject", "s3:PutObjectRetention", "s3:GetObject", "s3:GetObjectVersion"],
         "Resource": "arn:aws:s3:::<audit bucket>/*"
       },
       {
         "Effect": "Allow",
         "Action": ["s3:ListBucketVersions", "s3:GetBucketObjectLockConfiguration"],
         "Resource": "arn:aws:s3:::<audit bucket>"
       }
     ]
   }
   ```

7. **Instance metadata:** version 2 required, **hop limit 2**. With the default 1, a container cannot
   use the IAM role, and each upload fails.
8. **Images:** the server needs the right to download the images from `ghcr.io`. If they are not public,
   a person with access runs `docker login ghcr.io` on the server with a token that has only
   `read:packages`.

## Install

Copy this folder to the server. Put `masters/v1.json` of the repository and the 2 files of the drive in
the folder `data` (`data/<drive code>/v1.json` and `data/<drive code>/v1.candidates.json`; the folder must have the drive code as its name). The version in the 2 files must be 1. The container does not run as root, so run `chmod -R a+rX data`.

1. Make the settings, 1 time. `IMAGE_TAG` is the first 7 characters of a commit on
   `main` with green `build` jobs. It must contain R1-139, else the codes stay random:

   ```sh
   PORTAL_HOST=<portal name> CONSOLE_HOST=<console name> FILES_BUCKET=<bucket> AUDIT_BUCKET=<bucket> \
     IMAGE_TAG=<7 characters> OTP_CODE=<6 digits> bash make-settings.sh settings
   ```

   The folder `settings` has all passwords and keys. Never copy it to a chat, an e-mail or the
   repository. If it is lost, the stored data cannot be read.

2. Make the database and load the master data:

   ```sh
   alias prb='docker compose --env-file settings/compose.env'
   prb pull
   prb up -d --wait postgres redis
   prb run --rm tools node node_modules/@prb/db/dist/cli.js bootstrap
   prb run --rm tools node node_modules/@prb/db/dist/cli.js migrate
   prb run --rm tools node node_modules/@prb/profile/dist/cli.js masters load --file /data/v1.json --reason "test server"
   ```

3. Start the services and look at them:

   ```sh
   prb up -d
   prb ps
   prb logs --since 5m otp api-candidate worker
   ```

   Expected log lines: `test_server_code_enabled` (OTP service and candidate group) and
   `notification_fake_senders_enabled` (worker). `ConfigError` or a restart shows a wrong setting; the
   line names it.

4. Make the first super admin. The first password shows 1 time and is valid for 72 hours:

   ```sh
   prb run --rm tools node node_modules/@prb/staff/dist/cli.js create-super-admin --email <address> --name "<name>"
   ```

   This person logs in to the console, sets up the authenticator app, changes the password, and makes a
   second super admin for a second person. The staff ID is in the address of the staff page
   (`/staff/<id>`).

5. Record the drive:

   ```sh
   prb run --rm tools node node_modules/@prb/drive-config/dist/cli.js record "/data/<drive code>/v1.json" --root /data --actor <staff id> --reason "demonstration"
   ```

   Then 1 super admin prepares the version in the console, the second one approves it, and it is
   published.

## Check before the demonstration

- [ ] `https://<portal name>` opens with a correct certificate, and `/health` gives `404`
- [ ] A computer outside the known addresses cannot open the portal
- [ ] A new candidate registers with the fixed OTP for the mobile number and the e-mail address
- [ ] The profile, the EFR form, the photo, the signature and a PDF document are accepted
- [ ] The application is submitted, and the application PDF downloads
- [ ] All persons, photos, signatures and documents are invented

Each candidate needs a different mobile number and e-mail address. 1 number gets at most 5 codes in 1
hour and 15 in 1 day.

## Other operations

- **New version of the software:** change `IMAGE_TAG` in `settings/compose.env`, then `prb pull`, the
  `migrate` command of step 2, and `prb up -d`.
- **Stop:** `prb down`. The data stays in the Docker volumes.
- **After the tests:** empty the files bucket and stop the server. The objects of the audit bucket can be
  deleted after 1 day.
- **Staff password reset:** it does not work here, because its code is random and no message goes out.
  Use `reset-super-admin-2fa` for a lost authenticator app.
- There is no backup. Do not keep anything on this server that you need later.
