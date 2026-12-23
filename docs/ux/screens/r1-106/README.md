# Screens of R1-106

Pictures of the staff account pages of the console. All data is invented. The spec
`apps/console/e2e/admin/staff-shots.spec.ts` makes them with `R1_106_SCREENS=1`.

The name of a file is `<page>-<theme>-<width>.png`. The width is 1366 px or 375 px.

| Page                                                                    | Light                                                                                            | Dark                                                                                         |
| ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------- |
| `list`: the list `/staff`, with the warning for 1 super admin           | [list-light-1366.png](list-light-1366.png), [list-light-375.png](list-light-375.png)             | [list-dark-1366.png](list-dark-1366.png), [list-dark-375.png](list-dark-375.png)             |
| `account`: 1 account `/staff/<id>`                                      | [account-light-1366.png](account-light-1366.png), [account-light-375.png](account-light-375.png) | [account-dark-1366.png](account-dark-1366.png), [account-dark-375.png](account-dark-375.png) |
| `grant`: the scope of a new permission                                  | [grant-light-1366.png](grant-light-1366.png), [grant-light-375.png](grant-light-375.png)         | [grant-dark-1366.png](grant-dark-1366.png), [grant-dark-375.png](grant-dark-375.png)         |
| `confirm`: the confirmation page of "Disable the account"               | [confirm-light-1366.png](confirm-light-1366.png), [confirm-light-375.png](confirm-light-375.png) | [confirm-dark-1366.png](confirm-dark-1366.png), [confirm-dark-375.png](confirm-dark-375.png) |
| `new`: the form `/staff/new`                                            | [new-light-1366.png](new-light-1366.png), [new-light-375.png](new-light-375.png)                 | [new-dark-1366.png](new-dark-1366.png), [new-dark-375.png](new-dark-375.png)                 |
| `created`: the screen after the create. A mask hides the first password | [created-light-1366.png](created-light-1366.png), [created-light-375.png](created-light-375.png) | [created-dark-1366.png](created-dark-1366.png), [created-dark-375.png](created-dark-375.png) |

The pictures of `created` in Light show "Dark" as the selected button: the test changes only the
theme attribute, because a new load of the page removes the first password.
