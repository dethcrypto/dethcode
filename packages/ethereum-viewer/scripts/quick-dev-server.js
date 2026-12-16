// @ts-check
/**
 * Quick dev server: the deployed DethCode host with the local extension.
 *
 * Proxies everything to the deployed host (code.deth.net: same VS Code build,
 * patches, theme, settings and Solidity/Vyper extensions as production),
 * except the ethereum-viewer extension, served from this package's dist/.
 *
 * Over plain http the host loads its built-in extensions from
 * /static/extensions/0/<name> on its own origin (see getProductInfo in
 * vscode-host's workbench.ts), which is the hook used here.
 *
 * Env: PORT (3000), DETH_QUICK_UPSTREAM (https://code.deth.net),
 * DETH_ADDRESS / DETH_EXPLORER (where a bare http://localhost:PORT/ goes).
 */
const fs = require("fs");
const http = require("http");
const https = require("https");
const path = require("path");

const PORT = Number(process.env.PORT || 3000);
const UPSTREAM = new URL(process.env.DETH_QUICK_UPSTREAM || "https://code.deth.net");
const ADDRESS = process.env.DETH_ADDRESS || "";
const EXPLORER = process.env.DETH_EXPLORER || "";

const EXT_ROOT = path.resolve(__dirname, "..");
const EXT_PREFIX = "/static/extensions/0/";
const LOCAL_EXT = "ethereum-viewer";
const LOCAL_FILES = /^(package\.json|package\.nls\.json|dist\/(?!\.\.\/).+)$/;

const MIME = {
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
};

const FORWARDED_REQUEST_HEADERS = [
  "accept",
  "accept-encoding",
  "accept-language",
  "if-none-match",
  "if-modified-since",
  "range",
  "user-agent",
];

/** @param {http.ServerResponse} res */
function serveLocal(rest, res) {
  const file = path.resolve(EXT_ROOT, rest);
  const relative = path.relative(EXT_ROOT, file).split(path.sep).join("/");
  // Re-test after resolving, so dist/../src/... can't reach other files.
  if (!LOCAL_FILES.test(relative)) {
    res.writeHead(404).end();
    return;
  }
  fs.readFile(file, (err, body) => {
    if (err) {
      res.writeHead(404, { "content-type": "text/plain" });
      res.end(
        rest.startsWith("dist/")
          ? `${rest} not built yet: is webpack --watch running?`
          : "not found"
      );
      return;
    }
    res.writeHead(200, {
      "content-type": MIME[path.extname(file)] || "application/octet-stream",
      "cache-control": "no-store",
      "access-control-allow-origin": "*",
    });
    res.end(body);
  });
}

/**
 * @param {http.IncomingMessage} req
 * @param {http.ServerResponse} res
 * @param {string} upstreamPath
 */
function proxy(req, res, upstreamPath) {
  /** @type {http.OutgoingHttpHeaders} */
  const headers = {};
  for (const name of FORWARDED_REQUEST_HEADERS) {
    if (req.headers[name]) headers[name] = req.headers[name];
  }

  const upstreamReq = https.request(
    new URL(upstreamPath, UPSTREAM),
    { method: req.method, headers },
    (upstreamRes) => {
      const out = { ...upstreamRes.headers };
      delete out["strict-transport-security"];
      if (typeof out.location === "string") {
        out.location = out.location.replace(UPSTREAM.origin, "");
      }
      res.writeHead(upstreamRes.statusCode || 502, out);
      upstreamRes.pipe(res);
    }
  );
  upstreamReq.on("error", (err) => {
    res.writeHead(502, { "content-type": "text/plain" });
    res.end(`quick dev: ${UPSTREAM.origin} unreachable (${err.message})`);
  });
  upstreamReq.end();
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url || "/", "http://localhost");

  if (req.method !== "GET" && req.method !== "HEAD") {
    res.writeHead(405).end();
    return;
  }

  // Bare / opens the contract from the env, like etherscan.deth.net/address/0x...
  if (url.pathname === "/" && !url.search && (ADDRESS || EXPLORER)) {
    const target = ADDRESS ? `/address/${ADDRESS}` : "/";
    const query = EXPLORER ? `?explorer=${encodeURIComponent(EXPLORER)}` : "";
    res.writeHead(302, { location: target + query }).end();
    return;
  }

  if (url.pathname.startsWith(EXT_PREFIX)) {
    const [name, ...rest] = url.pathname.slice(EXT_PREFIX.length).split("/");
    if (name === LOCAL_EXT) {
      serveLocal(decodeURIComponent(rest.join("/")), res);
    } else {
      proxy(req, res, `/extensions/${name}/${rest.join("/")}${url.search}`);
    }
    return;
  }

  proxy(req, res, url.pathname + url.search);
});

// localhost only: the proxy and the extension sources are not for the LAN.
server.listen(PORT, "localhost", () => {
  console.log(`quick dev: http://localhost:${PORT}`);
  console.log(`  host:      ${UPSTREAM.origin} (deployed build)`);
  console.log(`  extension: ${EXT_ROOT}/dist (local, rebuilt by webpack --watch)`);
  if (ADDRESS || EXPLORER) {
    console.log(`  / opens:   ${ADDRESS || "(no address)"} on ${EXPLORER || "etherscan"}`);
  }
  console.log("  Any contract: /address/0x...?explorer=<name>");
});
