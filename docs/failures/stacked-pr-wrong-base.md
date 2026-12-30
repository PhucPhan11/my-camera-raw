# Stacked pull request merged into the wrong branch

## Summary

Pull request #4 was merged and its issue was closed, but its code was not in `main`. Pull request #5 brought it over.

## Cause

#4 was stacked on the branch of #3. #3 was merged first, but its branch was not deleted, so #4 still targeted that branch and not `main`.

## Prevention

Prefer one pull request at a time, each targeting `main`. If a stack is needed, change the base of the next pull request to `main` after merging the one below it, and before merging the next.

## Detection

After merging, check that the commit reached `main`. This prints the merged branches that did not:

```sh
git fetch
git branch --remotes --no-merged origin/main
```

This is a manual step, because whether a branch should be in `main` depends on what it is for.
