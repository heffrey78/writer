# Untitled Recipe Book

This book uses the [Writer](https://github.com/heffrey78/writer) format: plain Markdown and YAML files that you can edit in the Writer app, on github.com, or in any text editor.

## Where things go

| Path | What it holds |
|---|---|
| `book.yaml` | Title, author, and any kinds of entry of your own. |
| `dictionary.txt` | Words the spell checker should accept. Names in the index are known already. |
| `recipes/` | The book. Each chapter is a folder with a `_chapter.yaml`; each recipe is a `.md` file inside it. |
| `recipes/_order.yaml`, `_chapter.yaml` | **Order.** The chapters, and each chapter's recipes, by ID. The `01-` numbers in file names are just for tidy browsing. |
| `index/ingredients/`, `sources/` | One file per ingredient, or source a recipe came from. |
| `notes/` | Notes: ideas, and how a recipe went. |
| `diagrams/README.md`, `diagrams/*.svg` | **Generated** snapshots: which recipes use each ingredient. |

## Writing by hand

- Start every recipe and index file with a `---` front matter block. A recipe's says what it `makes` ("4 servings") and how long it `takes` ("40 minutes").
- List a recipe's ingredients under the heading `## Ingredients`, one to a line, each starting with its amount: `- 400 g chickpeas`. Write its steps under `## Method`, as a numbered list or a paragraph each.
- Group either with a deeper heading, such as `### For the dressing`.
- Keep each paragraph on **one line**, with a blank line between paragraphs.
- Every record has an ID such as `ing_7f3k2q`. Never change an ID; rename files and titles freely.
- Mention an ingredient in a recipe as `[chickpeas](#ing_7f3k2q)`.

## Checking your work

Every push runs the validator in GitHub Actions (`.github/workflows/validate.yml`). To run it yourself, with Node 22.18 or later: `node .github/writer/validate.mjs`.
