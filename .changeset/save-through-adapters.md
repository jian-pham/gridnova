---
'gridnova': minor
---

Saving through an adapter: `odataSource`, `restSource` and `graphqlSource` have a `save` handler for `onSave`. It sends inserts, updates and deletes as OData requests (with ETags) or one atomic `$batch` (JSON or multipart), REST calls or GraphQL mutations, writes the server's answers (new keys, ETags) back into the rows, and puts the server's errors on the rows and cells they name, as `save()` already shows them. When some requests fail, the rows that went through are not sent again on the next save. New `localeText` keys, in every locale: `saveRequestFailed`, `saveNetworkFailed`, `saveNotApplied`.
