# RAW photos can contain GPS data

## Summary

The first example photo contained the coordinates of where it was taken. This repository is public, and pushed files can stay retrievable after they are deleted. It was noticed before the first push.

## Cause

Cameras and phone apps write GPS data into RAW files. Nothing in Git or in the app shows it.

## Prevention

Commit a copy without GPS data, and keep the original outside the repository:

```sh
exiftool -gps:all= "-xmp:gps*=" -o example/PHOTO.ARW path/to/original/PHOTO.ARW
```

The artist name, copyright and capture time stay in the file. Ask the owner if those may be public.

## Detection

Before committing a photo, run the command below. It must print nothing.

```sh
exiftool -a -u -G1 -s "-*GPS*" example/PHOTO.ARW
```

This is a manual step. CI does not download Git LFS files, and a failure in CI would come after the photo was already public.
