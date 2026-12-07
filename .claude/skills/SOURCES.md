# Design skills (copied)

The owner decided (2026-12-07) that the UX design and the mockups of R1-38 use these 3 design
skills. Cloud sessions do not install plugins from other marketplaces, so the skills are copied
here from the commits below. Claude Code loads each folder as a project skill.

| Folder                   | Source                                                       | Commit                                     | Version | License                         |
| ------------------------ | ------------------------------------------------------------ | ------------------------------------------ | ------- | ------------------------------- |
| `hallmark`               | [Nutlope/hallmark](https://github.com/Nutlope/hallmark)      | `04977e15f3dfd6ee4b74c887dac3eb52665d6c92` | 2.0.0   | MIT (`LICENSE`)                 |
| `design-taste-frontend`  | [Leonxlnx/taste-skill](https://github.com/Leonxlnx/taste-skill) | `952435f63acece7d2fcb4b4d3c1786c1c43603e0` | 2.5.1   | MIT (`LICENSE`)                 |
| `impeccable`             | [pbakaus/impeccable](https://github.com/pbakaus/impeccable)  | `d94baf8aebc4a470f0e81cddcb0795d7bf4b76a8` | 4.13.1  | Apache-2.0 (`LICENSE`, `NOTICE.md`) |

Paths in the source repositories: `skills/hallmark`, `skills/taste-skill` and
`plugin/skills/impeccable`. The files are not changed. Only the `LICENSE` and `NOTICE.md` files of
the repository root are added to the folders that did not have them.

Not copied: the hooks and the agents of the impeccable plugin. A hook would run on each session
and each edit.

Notes:

- These files are tools for the agents. They are not part of the product. Docker builds, ESLint,
  Prettier and Semgrep leave out `.claude/` or `.claude/skills/`.
- The photographs of `design-taste-frontend` have their licenses in the `credits.json` files.
  A page that uses one must show its credit.
- `impeccable/scripts/impeccable` downloads its engine binary to `~/.impeccable` on the first use.
  The download is checked against `scripts/engine-checksums.txt`.
- `hallmark/scripts/imagegen.mjs` calls Together AI only when `TOGETHER_API_KEY` is set. Do not set
  it in this repository.
- To update a skill, copy the folder again from a new commit, and change this table.
