# R1-140: the 1-server installation for tests

**Goal:** the portal runs on 1 AWS EC2 server (2 processors, 8 GB of memory, 100 GB disk) for function
tests and for the demonstration of the candidate part of EFR to the Board.

**Decision of the project owner (2026-12-28):** AWS is the cloud. First 1 EC2 server for tests. The
production servers come later.

**Test cases:** [R1-140-test-server.test-cases.md](R1-140-test-server.test-cases.md)

## What it has

1. `infra/test-server/docker-compose.yml`: the 7 services, PostgreSQL, Redis and Caddy. Only Caddy has
   public ports. The service `tools` runs the installation commands with the login of the owner.
2. `infra/test-server/Caddyfile`: HTTPS certificates and the paths of each host, as in section 3.2 of
   the AWS plan.
3. `infra/test-server/make-settings.sh`: 1 settings file for each service, with new secrets that only
   the server has.
4. `infra/test-server/README.md`: what the AWS team prepares, the installation, the checks.

## What it does not have

- No RDS, no ElastiCache, no load balancer, no backup, no second server: those are R1-32 and R1-33.
- No real SMS or e-mail. The fixed OTP is R1-139.
- No drive file: the EFR rules are a draft, and the repository is public.
