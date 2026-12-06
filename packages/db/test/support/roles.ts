// The attributes of the 4 project roles (TC-R1-02-01, -02, -51).
export const ROLE_ATTRIBUTES = [
  {
    rolname: 'prb_app',
    rolcanlogin: true,
    rolsuper: false,
    rolcreatedb: false,
    rolcreaterole: false,
    rolreplication: false,
    rolbypassrls: false,
  },
  {
    rolname: 'prb_migrator',
    rolcanlogin: true,
    rolsuper: false,
    rolcreatedb: true,
    rolcreaterole: false,
    rolreplication: false,
    rolbypassrls: false,
  },
  {
    rolname: 'prb_owner',
    rolcanlogin: false,
    rolsuper: false,
    rolcreatedb: false,
    rolcreaterole: false,
    rolreplication: false,
    rolbypassrls: false,
  },
  {
    rolname: 'prb_read',
    rolcanlogin: false,
    rolsuper: false,
    rolcreatedb: false,
    rolcreaterole: false,
    rolreplication: false,
    rolbypassrls: false,
  },
];
