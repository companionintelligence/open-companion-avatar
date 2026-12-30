# Publishing a Studio guide

Studio saves personal guides in the current browser. Exporting a pack creates a local JSON file. To share one with other visitors, a Marketplace operator can add a reviewed pack to the catalog served at `/studio/catalog.json`. There is no browser endpoint for writing that file.

## Review and stage a guide

1. In Companion Avatar Studio, export a guide. In a separate browser session, import it, inspect the role, direction and example, then preview the body, outfit, manner, lighting and voice. Check the text for unintended instructions, private details and claims you cannot support. Confirm permission to share the guide. The catalog is readable by everyone with access to this app.
2. Use Node 22.18 or newer from the repository root. Work on a copy of the current catalog, or start with a JSON array `[]` for a new installation. Keep backups and the original export outside the served directory.
3. Run the publisher against the staging copy. Review the diff before deployment.

```sh
review_dir="$(mktemp -d)"
cp apps/web/public/studio/catalog.json "$review_dir/catalog.json"
node scripts/studio/publish.mjs --catalog "$review_dir/catalog.json" --approve ~/Downloads/guide.companion.json
diff -u apps/web/public/studio/catalog.json "$review_dir/catalog.json"
```

Use a private staging directory on shared machines. Change the paths in the example to suit the deployment. A successful command changes just the specified local catalog. For an image build, copy the reviewed file to `apps/web/public/studio/catalog.json`, rebuild the web image and deploy it through the normal Marketplace release process. For an operator-managed directory, update the file in that directory and mount the **directory** read-only in the web container. An individual file mount can keep serving an old inode after atomic replacement.

Reopen Studio on the deployed app. Verify the new guide appears once and can be previewed. Confirm the served JSON matches the reviewed file. A failed fetch should leave personal guides intact.

## Asset checks

The browser exports an `assets` list for each referenced body, portrait and expression file. The importer and CLI compare the path, SHA-256 fingerprint and usage note with the bundled registry. Short settings-only records remain valid for a curated catalog. The CLI writes settings only, and the receiving app resolves them against its own allowed assets. A fingerprint identifies a specific version and does not grant reuse rights or authenticate the author.

## Removing or replacing a guide

Remove by the name shown in the catalog. To change a guide while retaining its name, remove and then approve its replacement on the same staging copy. Publish the final copy once. To roll back, redeploy the previous reviewed catalog. Removing a guide from the catalog does not delete a visitor's personal copy.

```sh
node scripts/studio/publish.mjs --catalog "$review_dir/catalog.json" --remove "Nora"
```

## Limits and verification

The CLI and app share [the pack validator](../apps/web/src/studio/format.ts). The publisher accepts one UTF-8 JSON pack of at most 8192 bytes per approval. A catalog can contain up to 48 guides. The CLI rejects extra keys, unknown references, duplicate names, invalid catalogs, missing removal targets and attempts to replace an existing entry by approval. Names are compared after Unicode normalization, whitespace normalization and uppercasing. Validation is a format check. Human review is still needed for the guide's behavior and content.

The publisher uses an exclusive sibling lock and stages a synced, web-readable file before renaming it into place. In case of interruption, verify no publisher is running and inspect the original file before clearing an abandoned `.catalog.json.lock`. Run the CLI tests against isolated temporary fixtures with the following command.

```sh
pnpm exec vitest run scripts/studio/publish.test.mjs
```
