# R1-140 test cases: the 1-server installation for tests

| ID           | Test case                                                                                                     |
| ------------ | ------------------------------------------------------------------------------------------------------------- |
| TC-R1-140-01 | Each service accepts the settings of `make-settings.sh` in production mode. The admin group has no fixed code |
| TC-R1-140-02 | The shared keys are equal in the services. Each run makes new secrets                                         |
| TC-R1-140-03 | Only the owner of the files can read them. A second run stops and replaces nothing                            |
| TC-R1-140-04 | A missing or bad input stops the script before it writes a file                                               |
| TC-R1-140-05 | Only the web server has public ports. Only the service `tools` gets the login of the database owner           |
| TC-R1-140-06 | The web server sends each path to the correct service. `/health` gives 404 from outside                       |
| TC-R1-35-24  | Extended: the second Compose file. Its other images have a digest                                             |
