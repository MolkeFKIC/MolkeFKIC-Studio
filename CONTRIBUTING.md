# Contributing to StudioCG

Thanks for taking a look. StudioCG is a beta, so things still move quickly.

## Build and run

You need Node.js and npm.

```
npm install
npm run dev          # run the app in development
npm run dist:win     # build the Windows installer
```

## Before you open a pull request

- Run `npm run verify`. It must pass on your branch.
- Emulation output must not change unless that is the point of your change. `npm run test:golden` checks that the output stays bit-identical.
- Every machine limit needs a source. If you can't find one, label the value as a stand-in and say so in the docs.
- Keep real brand names out of the app's UI, icon and window title. Docs may name equipment when they cite a spec.
- For anything big, open an issue first so we can agree on the approach.
- Keep each pull request to one job, and explain what you changed and why.

## Licence

By contributing you agree that your work is released under the MIT licence in `LICENSE`.
