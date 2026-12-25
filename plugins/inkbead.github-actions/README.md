# Workflow runs

Shows the GitHub Actions runs of your repositories: a card while one runs, and whether it passed.

## What you see

- **A card for each run** that is queued, running or waiting for approval. When the run ends the card says Passed, Failed, Timed out or Did not start, and then goes away. A cancelled or skipped run goes away at once. A press opens the run on github.com.
- **The widget "Latest runs"** with the newest run of each repository. "Not found" means that the name is wrong, or that the token may not see the repository.

## What to enter

- **Access token:** a token that may read Actions. Make a fine-grained one: github.com → Settings → Developer settings → Personal access tokens → Fine-grained tokens. Choose only the repositories you want to watch, and the repository permission Actions with read-only access.
- **Repositories:** each one as `owner/name`. The first six are watched.
- **Only runs started by:** optional. A user name, to leave out everybody else's runs.

## What it contacts

`api.github.com`, about every 30 seconds, one request for each repository. It asks less often while no run is on show and Home stays closed. The token stays in your Mac's Keychain and is sent to `api.github.com` only.

Not made or approved by GitHub.
