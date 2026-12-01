// A second copy of the API for the live test, on its own port, so its log can be read.
// Its own test database (abra_ui1201_test) and job queue; development message and payment providers.
console.log('ABRA E2E TEST SERVER starting on port 4010...');
const path = require('node:path');
const fs = require('node:fs');
// Keep a copy of this test server's output, so the test can read the sign-in code.
const logFile = 'C:/Users/user/AppData/Local/Temp/claude/5b5900dd7b4ed96f/d489ba7f-6ee1-4bbe-9638-6103810a3f23/scratchpad/e2e_api.log';
fs.writeFileSync(logFile, '');
for (const stream of [process.stdout, process.stderr]) {
  const write = stream.write.bind(stream);
  stream.write = (chunk, ...rest) => {
    fs.appendFileSync(logFile, chunk);
    return write(chunk, ...rest);
  };
}
const backend = 'D:\\New_project\\abra-travels\\backend';
process.chdir(backend);
process.env.PORT = '4010';
process.env.CORS_ALLOWED_ORIGINS = 'http://localhost:5010';
process.env.MONGODB_URI = 'mongodb://localhost:27017/abra_ui1201_test?directConnection=true';
process.env.QUEUE_PREFIX = 'abra-ui1201';
require(path.join(backend, 'dist', 'main.js'));
