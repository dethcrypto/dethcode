// Installs packages/vscode-host with Yarn, which the full build needs.
// Skipped when Yarn is missing: `pnpm dev:quick` doesn't use vscode-host.
const { execSync } = require("child_process");
const path = require("path");

const hasYarn = (() => {
  try {
    execSync("yarn --version", { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
})();

if (!hasYarn) {
  console.warn(
    "postinstall: yarn not found, skipping packages/vscode-host install.\n" +
      "  Fine for `pnpm dev:quick`. For the full build: `corepack enable` (or install yarn 1), then `pnpm install` again."
  );
  process.exit(0);
}

execSync("yarn", {
  cwd: path.join(__dirname, "..", "packages", "vscode-host"),
  stdio: "inherit",
});
