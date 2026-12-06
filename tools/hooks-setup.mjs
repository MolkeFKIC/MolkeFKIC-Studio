// Runs on npm install: points git at .githooks so the pre-push check is on. Does nothing outside a git checkout.
import { execSync } from 'node:child_process';
try { execSync('git rev-parse --git-dir', { stdio: 'ignore' }); execSync('git config core.hooksPath .githooks'); } catch { /* not a git checkout */ }
