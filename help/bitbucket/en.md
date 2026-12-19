# Get a Bitbucket Cloud token

1. Open [your Atlassian tokens](https://id.atlassian.com/manage-profile/security/api-tokens) and choose **Create API token with scopes**.
2. Enter a name and expiration; select **Bitbucket** as the application.
3. To read the board, grant `read:user:bitbucket`, `read:workspace:bitbucket`, `read:repository:bitbucket` and `read:pullrequest:bitbucket`.
4. Generate and copy the token, then paste it into Repo Board. Atlassian shows it only once.
5. For Basic authentication, enter your Atlassian account email when connecting or renewing the token. Leave it blank for Bearer. If the token alone returns a 401, try adding your email.

## CI and Bitbucket Pipelines

Repo Board reads CI statuses published for the PR commit using
`read:repository:bitbucket`. Without published statuses, it shows “No data”.
`read:pipeline:bitbucket` allows access to Bitbucket Pipelines runs, steps and
logs, but Repo Board does not yet retrieve these details.
This scope is optional: adding it does not create CI statuses or configure a pipeline.

## Permissions by use

- **Read only:** the four scopes in step 3 cover the profile, workspace and
  repository catalog, pull requests, branches and CI commit statuses.
- **Delete branches in Repo Board:** keep all four read scopes and add **both**
  `write:repository:bitbucket` to delete branches and
  `admin:repository:bitbucket` to check branch restrictions.
  Your user must have write and administrator access to the repository.
- Token scopes do not grant extra user privileges. Admin and Write do not
  automatically include Read: select the read scopes separately.
- Admin is broad; do not grant it for read-only use. Without restriction access,
  the board works but deletion is blocked for safety. Default and protected
  branches cannot be deleted from Repo Board.
- `delete:repository:bitbucket` is not needed for branches; it allows repository
  deletion. Do not grant it for this use.

If you change permissions, generate a new token and update it in **Accounts**.
See [Atlassian’s official permissions](https://support.atlassian.com/bitbucket-cloud/docs/api-token-permissions/).

Treat the token like a password. See the [Atlassian guide](https://support.atlassian.com/bitbucket-cloud/docs/create-an-api-token/) and revoke the token when no longer needed.
