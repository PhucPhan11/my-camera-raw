# The graph said it was current, but was not

## Summary

A function added a second after a commit was missing from the knowledge graph. The status check still said "Current", and refreshing again did not add it. An AI tool would have trusted a graph with missing code. This was found in testing, before the graph was in use.

## Cause

The hooks from `graphify hook install` refresh the graph in the background after a commit. If a file is edited meanwhile, graphify 0.9.124 can read the old content but record the hash of the new one. From then on it treats the file as unchanged and skips it.

## Prevention

`scripts/graph.mjs` does not rely on graphify's hooks or its record of hashes:

- It hashes the code before and after each build, and builds again if the two differ.
- It saves its own snapshot only when they match, and the status compares the code with that snapshot.
- It runs `graphify update` with `--force`, so every file is read again.

## Detection

`npm run graph:status` lists files that differ from the snapshot. To test the refresh itself after changing `scripts/graph.mjs` or upgrading graphify: commit something, add a function to a file within a second, wait for the refresh, and check that `graphify explain` finds the function whenever the status is "Current".

This is a manual test, because CI does not have graphify.
