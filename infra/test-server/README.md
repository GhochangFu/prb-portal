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

   Add a lifecycle rule for the prefix `draft-documents/`: expire after 2 days, and delete the old versions
   after 1 day (the draft PDFs, R1-153).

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
         "Action": "s3:DeleteObject",
         "Resource": "arn:aws:s3:::<files bucket>/draft-documents/*"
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

## Add the guide "How to apply" of a drive (R1-144)

The public page `/drives/<drive code>/how-to-apply` shows the guide. Without a guide, the page gives
"not found" and no page has a link to it. A script makes the guide: it signs up 1 invented candidate on
this server, submits 1 application, and takes the pictures. The guide of a real drive is not in git.

1. The script runs on a computer with the repository and from a known address, not on the server. The
   drive must be published and open, and the portal must show it. Make the packages and the browser
   ready, 1 time:

   ```sh
   pnpm install
   pnpm turbo run build --filter=portal^...
   pnpm --filter portal exec playwright install chromium
   ```

2. Write the drive file, outside git, for example `<folder>/<drive code>.json`. The example is
   `apps/portal/guide/drives/t_guide_2018.json`. `profile` has the values of the profile boxes, `answers`
   has the answers of the form by field ID, and `texts` has the sentences for this drive only. Use only
   invented values, and no Aadhaar number. If a value is missing, the script stops and names the field
   with its options.

3. Make the guide. `GUIDE_OTP_CODE` is the fixed code of this server (`OTP_CODE` of step 1 of the
   installation). Type it at the question, so that it is not in the history of the shell:

   ```sh
   read -rs GUIDE_OTP_CODE && export GUIDE_OTP_CODE
   node apps/portal/guide/cli.ts --base-url https://<portal name> --drive-file <folder>/<drive code>.json --out <folder>/guides
   unset GUIDE_OTP_CODE
   ```

   It takes some minutes, and it waits for the PDF of the worker. The result is the folder
   `<folder>/guides/<drive code>` with `guide.json` and the pictures. Look at each picture before you
   publish it. Each run makes 1 new candidate with a new mobile number (`--mobile` gives a number).

4. On a server that was installed before R1-144, copy the new `docker-compose.yml` to the server and add
   the line `GUIDES_DIR=/guides` to `settings/portal.env`. Do not run `make-settings.sh` again.

5. Copy the folder to `guides/<drive code>` beside `docker-compose.yml`, and start the portal:

   ```sh
   chmod -R a+rX guides
   prb up -d portal
   ```

   The portal reads a changed guide at the next page load, with no restart.

6. After a new version of the drive, look if the guide is old. Exit code 0: the same version. 1: make the
   guide again. 2: there is no guide or no published drive.

   ```sh
   node apps/portal/guide/cli.ts --check --base-url https://<portal name> --drive <drive code> --out <folder>/guides
   ```

   Until then, the page shows the guide with the note that some details can differ and that the
   advertisement has the correct text.

## Check before the demonstration

- [ ] `https://<portal name>` opens with a correct certificate, and `/health` gives `404`
- [ ] A computer outside the known addresses cannot open the portal
- [ ] A new candidate registers with the fixed OTP for the mobile number and the e-mail address
- [ ] The profile, the EFR form, the photo, the signature and a PDF document are accepted
- [ ] The application is submitted, and the application PDF downloads
- [ ] The page of the advertisement has the link "How to apply, with pictures", and the guide opens
- [ ] All persons, photos, signatures and documents are invented

Each candidate needs a different mobile number and e-mail address. 1 number gets at most 5 codes in 1
hour and 15 in 1 day.

## Move the data from PostgreSQL 16 to 18

Only for a server that was made with PostgreSQL 16. PostgreSQL 18 cannot read the files of version 16, so the
data moves as a dump. The portal is off during these steps.

1. Stop all services except `postgres`, so that nothing writes.
2. Make the dump with the old server, in a folder that only you can read:
   `pg_dumpall -U prb > all.sql`. It holds personal data and the password hashes. Check that the exit code
   is 0 and that the last lines contain `PostgreSQL database cluster dump complete`.
3. Count the rows of each table in each database.
4. Stop `postgres`. Put the new `docker-compose.yml` on the server and start only `postgres`. It makes the
   empty volume `postgres18-data`.
5. Load the dump: `psql -U prb -d postgres < all.sql`. The only permitted error is
   `role "prb" already exists`.
6. Count the rows again and compare. Then run `ANALYZE` in each database and start all services.
7. Delete the dump when the portal works.

**To go back:** stop all services, put the old `docker-compose.yml` back and start them. The volume
`postgres-data` still has the data of step 2. Data that came after the move is then lost.

## Other operations

- **New version of the software:** change `IMAGE_TAG` in `settings/compose.env`, then `prb pull`, the
  `migrate` command of step 2, and `prb up -d`. On a server from before R1-173, do the next point first.
- **The virus scan (R1-173):** this server has no virus scan, so `api-admin.env` must have `FILES_SCAN=off`. A
  server that was made before R1-173 has no such line. Add it **before** `prb up -d`, or the admin group does
  not start:

  ```sh
  grep -q '^FILES_SCAN=' settings/api-admin.env || echo 'FILES_SCAN=off' >> settings/api-admin.env
  ```

- **Stop:** `prb down`. The data stays in the Docker volumes.
- **After the tests:** empty the files bucket and stop the server. The objects of the audit bucket can be
  deleted after 1 day.
- **The draft PDF (R1-153):** `DRAFT_PDF` in `api-candidate.env`. A server that was made before R1-153 has no
  such line and then uses `fallback`. Before the update, give the role the right `s3:DeleteObject` above.
- **The documents of an earlier application (R1-172):** `REUSE_DOCUMENTS_DRIVES` in `api-candidate.env`: the
  codes of the drives that offer them, with a comma between them. Empty or no line: no drive. Then
  `prb up -d` starts the candidate group again.
- **Bengali:** the portal shows only English (R1-151). To show Bengali, put `PORTAL_BENGALI=1` in
  `settings/portal.env`, then `prb up -d portal`. `0` or no line hides it again.
- **Staff password reset:** it does not work here, because its code is random and no message goes out.
  Use `reset-super-admin-2fa` for a lost authenticator app.
- There is no backup. Do not keep anything on this server that you need later.
