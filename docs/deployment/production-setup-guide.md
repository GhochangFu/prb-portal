# Production setup guide

WBPRB recruitment portal: database (Amazon RDS) and all other production requirements

28 December 2026. Draft for review. Based on version `0379442` of the project.

> **Where we stand:** the database steps passed in a test on a local PostgreSQL 16 server that copies the documented rights of an RDS administrator. Nothing has been run on Amazon Web Services (AWS) yet. Do a trial on a small RDS database before production.

## 1. Summary

We checked whether the project can create its database on Amazon RDS, the managed database service.

- **Problem found:** the setup command supplied with the project does not work with the documented rights of an RDS administrator. It needs full control of the server, and AWS does not give that to customers.
- **Solution ready:** a short SQL script does the same job. In the local test it produced the same database structure and access rights. The project code did not change.
- **Still to do:** a trial on real RDS, the other work in sections 5 to 8, and the decisions in section 2.

**The portal cannot go live yet.** These are the main reasons:

- AWS is not yet confirmed as the hosting provider.
- The automated setup of the servers and releases has not been built.
- No load test, failover test or restore test has been done.
- The official drive file for EFR Rifleman has not been supplied.

## 2. Before you start

### Decisions needed

| Decision                                                                   | Who decides   | Recommendation                                                            |
| -------------------------------------------------------------------------- | ------------- | ------------------------------------------------------------------------- |
| Use AWS, Mumbai region                                                     | Project owner | Yes. The budget is based on it                                            |
| May candidate data pass through a worldwide delivery network (CloudFront)? | Board         | If not, the design and price must change                                  |
| How staff reach the console                                                | Board         | Through a VPN, not the public internet                                    |
| How much data loss and downtime is acceptable                              | Board         | Propose 5 minutes of data and 1 hour of downtime, then prove it in a test |
| Second region                                                              | Project owner | Not for the first drive. Copy backups to a second Indian region           |

**Already decided by the project owner:** the internal security test is sufficient for EFR, and the project team
tests the hosting points.

### People needed

- A database operator, to do sections 3 and 4.
- A release manager, to install and update the portal.
- A second person, to check the important settings.
- At least two super administrators. Publishing a drive needs two different people.
- An on-call contact for opening and closing days.

## 3. RDS configuration

Use these values when you create the production database. A dagger (†) marks a value added in this guide as normal good practice. The others come from the deployment plan. The load test must confirm all sizes.

### 3.1 Database server

| Setting                 | Value                                                   | Why                                                                      |
| ----------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------ |
| Region                  | Mumbai, `ap-south-1`                                    | Data stays in India                                                      |
| Engine                  | PostgreSQL 18                                           | The version that the project uses                                        |
| Deployment              | Multi-AZ, with one standby                              | A second copy takes over if the first fails                              |
| Server size             | `db.m7g.xlarge`                                         | From the budget. Confirm in the load test                                |
| Storage                 | 200 GiB, type gp3                                       | From the budget                                                          |
| Storage autoscaling     | On, with an upper limit you choose                      | The database does not stop because the disk is full                      |
| Instance name           | Choose once and keep it, for example `prb-production` † | The portal stores the database address. A new address breaks every drive |
| Administrator name      | For example `prb_master` †                              | Do not use the name of one of the seven project roles in step 6          |
| Initial database name   | Leave empty †                                           | The script makes `prb_central`                                           |
| Encryption              | On †                                                    | It cannot be switched on later for an existing database                  |
| Deletion protection     | On                                                      | Prevents deletion by mistake                                             |
| Automatic minor updates | Off †                                                   | Update on a planned day, never during an open drive                      |
| Read replica            | One                                                     | For reports and the SQL team. Not in the budget                          |

### 3.2 Network

| Setting             | Value                                                                                   | Why                                                  |
| ------------------- | --------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| Subnets             | Two private data subnets, in two zones                                                  | Needed for the standby                               |
| Public access       | No                                                                                      | The database must not be reachable from the internet |
| Port                | 5432                                                                                    | PostgreSQL default                                   |
| Allowed connections | Only the API, OTP, worker, recorder and setup task, and named database users on the VPN | Everything else is refused                           |

### 3.3 Parameter group

Make a new parameter group for PostgreSQL 18. The default group cannot be edited.

| Parameter                             | Value                  | Why                                                                        |
| ------------------------------------- | ---------------------- | -------------------------------------------------------------------------- |
| `rds.force_ssl`                       | `1`                    | Only encrypted connections                                                 |
| `log_parameter_max_length`            | `0`                    | Keeps personal data out of the logs                                        |
| `log_parameter_max_length_on_error`   | `0`                    | The same                                                                   |
| `shared_preload_libraries`            | Must include `pgaudit` | Loads the audit tool. It records nothing by itself. Needs a restart        |
| `pgaudit.log`                         | `ddl,role`             | Records changes of tables, roles and rights. Set it in step 10, not before |
| `pgaudit.log_parameter`               | `0`                    | Keeps personal data out of the logs                                        |
| `auto_explain` with parameter logging | Off                    | Keeps personal data out of the logs                                        |

Use the same values for the read replica.

### 3.4 Backup and monitoring

| Setting                          | Value                                                                                                    |
| -------------------------------- | -------------------------------------------------------------------------------------------------------- |
| Automatic backups                | 35 days, with restore to a point in time                                                                 |
| Backup and maintenance time      | A quiet period at night †                                                                                |
| Long-term backup                 | A labelled snapshot after each drive closes. The policy is to keep it for 10 years after the recruitment |
| Send database logs to CloudWatch | On †                                                                                                     |
| Alarm: processor                 | Over 75% for 10 minutes                                                                                  |
| Alarm: connections               | Over 70% of the limit                                                                                    |
| Alarm: free storage              | Under 20%                                                                                                |

## 4. Setting up RDS, step by step

Do the whole section on a small trial database first, then on staging, then on production.

### Step 1. Prepare the network

- Make the private subnets in two zones, and an RDS subnet group that contains both.
- Make a security group that allows port 5432 only from the services in section 3.2.

### Step 2. Make the parameter group

- Enter the values from section 3.3.

### Step 3. Create the database server

- In the RDS console choose Create database, then PostgreSQL 18, and enter the values from section 3.
- Let AWS Secrets Manager hold the administrator password. †
- Wait until the status is Available. Check that Multi-AZ shows Yes and Public access shows No.
- Check that the parameter group shows In sync. If it shows Pending reboot, restart the database.

### Step 4. Prepare a computer to connect from

- It must be inside the private network, or on the VPN.
- Install the `psql` tool, version 16.
- Download the RDS certificate bundle from AWS.

### Step 5. Run the setup script

Copy the script from the [deployment plan, step 3a](aws-production-deployment.md#3a-make-the-roles-and-the-database) into a file named `setup-roles.sql`. Replace the parts in angle brackets and run:

```sh
psql "host=<RDS endpoint> dbname=postgres user=<administrator> sslmode=verify-full sslrootcert=<certificate file>" -f setup-roles.sql
```

The script is ready when the last line shows `COMMIT` and no line shows `ERROR`.

| If it stops                                                | What to do                                              |
| ---------------------------------------------------------- | ------------------------------------------------------- |
| Before the first `COMMIT`                                  | Nothing has changed. Correct the cause and run it again |
| After the first `COMMIT`, and `prb_central` does not exist | Run only the part that starts at `create database`      |
| After `prb_central` was made                               | Run only the part that starts at the second `begin`     |

### Step 6. Set the five passwords

Make a different password for each login with this command:

```sh
openssl rand -hex 32
```

Connect with the command from step 5, but without `-f setup-roles.sql`. Enter these lines one at a time. Each line asks for the password twice:

```text
\password prb_migrator
\password prb_app
\password prb_admin
\password prb_otp_dir
\password prb_recorder
```

> **Do not set a password in any other way.** This method encrypts it before it is sent, so the readable password does not appear in the server log.

The script makes seven roles:

| Role           | Used by                                     | Password |
| -------------- | ------------------------------------------- | -------- |
| `prb_owner`    | Owns the databases. Nobody signs in with it | No       |
| `prb_read`     | Read access for reports                     | No       |
| `prb_migrator` | Creating and updating tables                | Yes      |
| `prb_app`      | Candidate API and worker                    | Yes      |
| `prb_admin`    | Staff API                                   | Yes      |
| `prb_otp_dir`  | OTP service                                 | Yes      |
| `prb_recorder` | Service that records drive versions         | Yes      |

### Step 7. Check the result

Run the queries in the [deployment plan, step 3c](aws-production-deployment.md#3c-check-the-result). All of these must be true:

- There are seven roles, and `too_strong` is `f` (false) for all of them.
- Only `prb_owner` and `prb_read` have `login` = `f`.
- Only `prb_migrator` has `createdb` = `t` (true).
- There are two memberships: `prb_admin` in `prb_app`, and `prb_migrator` in `prb_owner`.
- The owner of `prb_central` is `prb_owner`.

### Step 8. Store the database addresses

Save one database URL for each login in AWS Secrets Manager. The `prb_migrator` URL is only for the setup task. Never give it, or the administrator password, to a running service.

| Secret                       | Login          | Used by               |
| ---------------------------- | -------------- | --------------------- |
| `CENTRAL_DATABASE_URL`       | `prb_app`      | Candidate API, worker |
| `CENTRAL_DATABASE_URL`       | `prb_admin`    | Staff API             |
| `OTP_DIRECTORY_DATABASE_URL` | `prb_otp_dir`  | OTP service           |
| `RECORDER_DATABASE_URL`      | `prb_recorder` | Recorder              |
| `MIGRATION_DATABASE_URL`     | `prb_migrator` | Setup task only       |

### Step 9. Create the tables and load the master data

Run these in a one-time task that uses the API image:

```sh
node node_modules/@prb/db/dist/cli.js migrate
node node_modules/@prb/profile/dist/cli.js masters load --file <path> --reason "<text>"
```

The first command must end without an error. The second must show `masters_loaded`. These commands have not been tried inside the API image yet, so test them in the trial.

### Step 10. Turn on the audit of direct database access

Follow the [deployment plan, step 4a](aws-production-deployment.md#4a-turn-on-the-sql-audit):

- Create the audit extension in `prb_central`, and later in each new drive database.
- Set `pgaudit.log` and `pgaudit.log_parameter` from section 3.3, and restart the database.
- Give each person with database access a personal login, and turn on full audit for that login.
- **Test on staging:** a person reads one table directly, and the read must show in the log. Do this on the main
  database and on the read replica.

These steps have not been tested on RDS yet. Nobody gets direct access in production before the staging test passes.
Limit who can read the logs, because values that a person types in a query show there.

### Step 11. Close the setup access

- Change the RDS administrator password, or rotate it in Secrets Manager.
- Delete any temporary task or computer that was used for the setup.
- Limit who can start the setup task.

### Later password changes

Use `\password` for that login again, update its secret, and restart the services that use it. The project README says to use the `bootstrap` command for this. Do not use it on RDS.

## 5. Other AWS resources

| Resource                 | Production value                                                                                                                       |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| Accounts                 | One for production and one for staging                                                                                                 |
| Application servers      | 3 `c7g.xlarge`, growing to 8 on peak days, tested to 12                                                                                |
| Worker servers           | 2 `c7g.large`                                                                                                                          |
| Container service        | Amazon ECS with 7 services, and an ECR image store with 6 repositories                                                                 |
| Load balancer            | One, private                                                                                                                           |
| CloudFront and WAF       | One for the portal, and one for the console if there is no VPN                                                                         |
| Internet exit (NAT)      | Two, each with a fixed address. The SMS provider must allow both                                                                       |
| Redis                    | Two separate ElastiCache instances (sessions, queues), each with a replica. Cluster mode off, `noeviction`, encrypted, with a password |
| File storage (S3)        | One private bucket for candidate files, about 3,000 GB                                                                                 |
| Audit storage (S3)       | One private bucket with Object Lock                                                                                                    |
| Secrets and certificates | Secrets Manager, KMS, and certificates for two web addresses                                                                           |
| Monitoring               | CloudWatch logs and alarms, and an OpenTelemetry collector                                                                             |

> **Audit storage:** once a file is saved, nobody can delete it before its date, including AWS root users. A second person must check `AUDIT_RETENTION_DAYS` before the first start. Use `1` on staging.

## 6. Services and content from others

| Need              | Detail                                                                                      | Who                        |
| ----------------- | ------------------------------------------------------------------------------------------- | -------------------------- |
| SMS relay         | Production address, both fixed addresses allowed, and the sending rate confirmed in writing | Company team               |
| DLT approval      | The text `WBPRB_ACC_ALERT` is not registered. Its SMS are refused until it is               | Company team, DLT operator |
| Email (ZeptoMail) | Verified sender domain, production key and sending limit                                    | Company team               |
| Web addresses     | Names for the portal and console, and access to change DNS                                  | Board                      |
| EFR drive file    | Official rules, dates, seats and edit period                                                | Board, project team        |
| Master data       | States, districts, subdivisions and police stations, with Bengali names                     | Board                      |
| Site content      | Helpline details, policies and checked Bengali texts                                        | Board                      |

A payment gateway is not needed while drives have no fee.

## 7. Software work still needed

| ID  | Work                                                                                          | Needed before      |
| --- | --------------------------------------------------------------------------------------------- | ------------------ |
| G1  | Trial of the setup script on real RDS                                                         | Installation       |
| G2  | Add the RDS certificates to the application images                                            | Installation       |
| G3  | Build and test the images for the chosen (Arm64) servers                                      | Installation       |
| G4  | Automated server setup and release process                                                    | Installation       |
| G5  | Virus scan of uploaded files: the code is ready (R1-173); turn the scan on in AWS and test it | Go-live            |
| G6  | Security scan of the system packages in the images                                            | Go-live            |
| G7  | Health check and queue alarm for the worker, which sends the OTPs                             | Go-live            |
| G8  | Monitoring inside the portal and console                                                      | Soon after go-live |
| G9  | Decide what to do if a staff sign-in or Aadhaar key leaks                                     | Go-live (decision) |
| G10 | Decide how to repair a drive whose creation stopped halfway                                   | Go-live (decision) |
| G11 | Audit of message changes and of direct database access                                        | Go-live            |

The roadmap also requires the Bengali texts (R1-130) before the EFR go-live.

## 8. Installing the rest of the portal

Do this after section 4. The [deployment plan](aws-production-deployment.md) has the exact commands.

1. Check the settings and keys. Two keys need a protected backup outside the main account: `STAFF_TOTP_KEY` and `AADHAAR_ENC_KEYS`. **If the Aadhaar key is lost, stored Aadhaar numbers cannot be read.**
2. Start the services in this order: worker; candidate API, staff API and OTP; recorder (only one copy); portal and console.
3. Check that every service is healthy.
4. Send one real SMS and one real email, and confirm that they arrive.
5. Create the first super administrator, who then creates the second.
6. Check from the internet that only the portal can be reached.
7. Record and publish the drive, and complete one full test application.

## 9. Go-live checklist

- [ ] All decisions in section 2 are approved in writing
- [ ] The setup script passed on real RDS
- [ ] G2 to G7 and G11 are finished, and G9 and G10 are decided
- [ ] The Bengali texts, policies and helpline details are approved
- [ ] The official drive file is approved, and each category that an edit can change to has its own document ID
- [ ] The company team has compared the approved SMS texts with the DLT portal, letter by letter
- [ ] On staging, a direct database read by a person shows in the audit log
- [ ] All SMS texts are approved, or the owner accepts the missing one in writing
- [ ] One real SMS and one real email arrived
- [ ] No database, Redis, storage or load balancer can be reached from the internet
- [ ] The backups of both encryption keys can be read
- [ ] Load test passed: 95% of API calls under 1 second, under 0.1% server errors, and no lost or duplicate application
- [ ] OTPs arrive on time while PDFs are being made
- [ ] Failover test passed for a server, a zone, the database and both Redis instances
- [ ] A full restore was completed within the agreed time
- [ ] A release was rolled back successfully
- [ ] Two super administrators have signed in with two-factor authentication
- [ ] The on-call list and provider contacts are ready

## 10. Budget

The budget PDF gives ₹1,42,166 for 30 days, or ₹1,63,490 with a 15% reserve, before GST and messages. It does not fully cover:

- Two Redis instances with replicas (not priced yet)
- Staging, including the production-size period for the load test (not priced yet)
- The read replica (not priced yet)
- A third application server: about ₹6,575 more for 30 days
- VPN, monitoring and virus scan: missing or only partly covered

**SMS is the largest uncertainty.** Each candidate gets at least two. For 15 lakh candidates at ₹0.15 each, two SMS cost ₹4,50,000 and three cost ₹6,75,000. Plan for three, and use the contracted rate.

## 11. What was tested

| Check                                                                | Result                     |
| -------------------------------------------------------------------- | -------------------------- |
| Original setup command, with full control of the server              | Passed                     |
| Original setup command, with the documented RDS administrator rights | **Failed**, at five points |
| New setup script, with the documented RDS administrator rights       | Passed                     |
| Creating all tables and a test drive after the script                | Passed                     |
| Database structure and rights compared with the original command     | Identical                  |
| Five logins: right password, wrong password                          | Accepted, refused          |
| Readable passwords in the server log                                 | None                       |
| Script stopped partway, then continued                               | Passed                     |
| Any of this on real RDS                                              | **Not tested yet**         |

The technical details are in [rds-setup-findings.md](rds-setup-findings.md).
