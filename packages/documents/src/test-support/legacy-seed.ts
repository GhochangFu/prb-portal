// The fixed values of the tests of the legacy form (R1-76, "Test world" of the plan). The values
// are synthetic. Each key starts with `fake-`.

/** K1: the checksum key of the tests (38 characters). */
export const K1 = 'fake-application-pdf-checksum-key-0001';

/** K2: a second checksum key of the tests. */
export const K2 = 'fake-application-pdf-checksum-key-0002';

// H1 to H3: the expected checksums. Each value was made 1 time outside the product code, with
// `printf '%s' '<message>' | openssl dgst -sha256 -hmac '<K1>'`, then in upper case. A test never
// calls checksumOf to get an expected value.

/** H1: the checksum of the message `50000001|RAJ KUMAR|06012002|9876500001|G|M` (vector L1) with K1. */
export const H1 = '05D6C808E1269C6751B48CE7745B564283D79E6E7FD470535AE5507A8E327DEA';

/** H2: the checksum of the message `TV26000001|PRIYA SEN|31071999|9876500002|C|F` (F1) with K1. */
export const H2 = '1FBD400FABD452A7510EB354D29FC387AAE06D892E1124CE68E5E72BFD3056DE';

/** H3: the checksum of the message `WC24000002|রাহুল মণ্ডল|15061995|9876610010|G|M` (UTF-8) with K1. */
export const H3 = '6FE40A7BC517CD48C31E3419B815CE82CC9A35F722B375B0D2C87F0C8CFD2BCF';
