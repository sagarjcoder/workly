// Disposable SMTP sink for the install test. No forwarding and no public port.
const fs = require("node:fs");
require("node:net").createServer(socket => {
  socket.setEncoding("utf8");
  socket.on("error", () => socket.destroy());
  const reply = msg => socket.write(msg + "\r\n");
  reply("220 local.test ESMTP");
  let buffer = "", data = false, body = "";
  socket.on("data", chunk => {
    buffer += chunk;
    while (buffer.includes("\n")) {
      const line = buffer.slice(0, buffer.indexOf("\n")).trimEnd();
      buffer = buffer.slice(buffer.indexOf("\n") + 1);
      if (data && line !== ".") body += line + "\n";
      else if (data) {
        fs.appendFileSync("/tmp/mail", body, {mode: 0o600});
        data = false;
        body = "";
        reply("250 queued");
      } else if (line === "DATA") {
        data = true;
        reply("354 message");
      } else if (line === "QUIT") socket.end("221 bye\r\n");
      else reply("250 OK");
    }
  });
}).listen(2525);
