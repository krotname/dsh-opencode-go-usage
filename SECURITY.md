# Security policy

## Reporting a vulnerability

Do not post vulnerability details in a public issue, pull request, commit or
test fixture. This includes examples of unintended credential disclosure,
unauthorized access to a usage snapshot or requests sent to an unexpected host.

1. If **Report a vulnerability** is available on the repository’s **Security**
   tab, use that private form.
2. Otherwise, open a [question](https://github.com/krotname/dsh-opencode-go-usage/issues/new?template=question.yml)
   asking `@krotname` for a private reporting channel. A public request should
   say only “Please provide a private contact for a security report.” Leave all
   optional fields empty. Wait for a private channel before sharing details.

In private, include the plugin and DSH versions, affected interface, expected
access boundary, observed impact and minimal steps using synthetic data. Do
not send real credentials, private addresses or complete configuration files.
Test only systems you control. Coordinate disclosure with the maintainer.

## If a secret was exposed

Revoke or rotate it with the provider. Remove the exposed material where you
can and notify the maintainer privately. Editing a post does not invalidate a
credential or remove copies others may have seen.
