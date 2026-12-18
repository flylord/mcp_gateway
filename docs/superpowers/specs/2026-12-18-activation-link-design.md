# Activation link for new users

## Why

The admin creates users who may be far away. Today the admin sees the user's password and TOTP secret and has to send both, so one message holds both factors and the admin knows them.

## Goals

- The admin never sees a user's password or TOTP secret.
- The admin sends a one time link by email himself. The gateway sends no mail.
- The same link replaces "Reset password" and "Reset TOTP".

## Non goals

- SMTP or any mail sending from the gateway.

## Approaches

- Show secrets and send them more safely: rejected, the admin still knows both factors.
- Gateway sends the mail: rejected, Human sends the mail himself.
- Activation link copied by the admin: chosen.

## Design

- Creating a user takes only the email. The user has no password and no TOTP and is pending activation.
- The admin gets `<gateway public url>/activate/<token>` with a Copy button.
- Only a hash of the token is stored. The link is valid 72 hours and works once.
- The activation page lives in the gateway API, next to the login page. The user picks a password, scans the QR, and enters one TOTP code. Only then is the account active.
- "Reset password" and "Reset TOTP" create the same kind of link and revoke tokens as today.
- The user list shows the pending state and offers a new link when the old one expired.
- The password field on the create form is removed.

## Left to the builder

- Table and migration shape (migrations live in `app/ui`).
- Whether the gateway CLI user creation also prints a link.
