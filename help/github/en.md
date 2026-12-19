# Get a GitHub token

1. Open [create a classic token](https://github.com/settings/tokens/new?scopes=repo,read:org&description=Repo%20Board).
2. Give it a name, choose an expiration and select `repo` and `read:org`.
3. Generate and copy the token, then paste it into Repo Board. GitHub shows it only once.
4. If your organization uses SSO, authorize it under [your tokens](https://github.com/settings/tokens) with **Configure SSO**.

Alternatively, use a [fine-grained token](https://github.com/settings/personal-access-tokens/new). Choose the owner and repositories; grant read access to Metadata, Pull requests, Checks and Commit statuses, and read and write access to Contents to delete branches. Read-only Administration allows protection checks. Some organizations must approve the token.

The classic `repo` scope grants broad access to your repositories. Treat the
token like a password and revoke it on GitHub when no longer needed.
