# R1-139 test cases: the fixed code of the test server

Owner decision of 2026-12-28: 1 fixed OTP on the test server only. Production stays random.

| ID           | Test case                                                                                                                       |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| TC-R1-139-01 | A portal host with the word `test` or `demo` accepts `TEST_SERVER_OTP_CODE`                                                     |
| TC-R1-139-02 | Another host, a bad address or no address stops the start. The error names the setting and shows no code                        |
| TC-R1-139-03 | No `NODE_ENV` is as strict as production. `development` and `test` also accept no address or a local address, but no other host |
| TC-R1-139-04 | A value that is not 6 ASCII digits stops the start                                                                              |
| TC-R1-139-05 | Without the setting, each code is random                                                                                        |
| TC-R1-139-06 | The candidate purposes get the code. The staff password reset stays random                                                      |
| TC-R1-139-07 | The code verifies 1 time and only after a request, for a mobile number and an e-mail address (real Redis)                       |
| TC-R1-139-08 | The life of 600 s and the 5 tries stay                                                                                          |
| TC-R1-139-09 | A password reset for an unknown account is not verified by the code                                                             |
| TC-R1-139-10 | The 2 codes of a contact change request are the code                                                                            |
| TC-R1-139-11 | The OTP service writes 1 warn line at the start, without the code. Without the setting it writes none                           |
| TC-R1-139-12 | The candidate group of the API does the same                                                                                    |
