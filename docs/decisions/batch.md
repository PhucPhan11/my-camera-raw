# Changing several photos at once

**Decision:** one photo is the source, the other selected photos are changed after it. Every change is shown before anything is written, and one button undoes all of it.

## How it works

- The active photo is the source at first. Its changes count even if they are not saved.
- There is no IPC call for this. The page reads each photo with `openPhoto` and saves it with `saveSettings`, one after the other. So each file gets the same protection as when it is saved alone: a backup, and a check whether another program changed it since it was read.
- A photo is left out, with the reason, if it is a JPEG, if its sidecar is damaged, or if it does not say what is needed.
- Stopping keeps the photos that are done. The notice offers to undo those.

## Copying settings

- Only settings that this app can change are copied. Crop, masks, retouching, looks and profiles are not.
- A setting that the source does not have is removed from the other photos. Otherwise they would not look like the source.
- "As Shot" is copied without Temperature and Tint, because those numbers are what the camera measured for the source. They are removed, and each photo uses the light of its own camera data.
- "Auto" becomes "Custom" with the numbers of the source. Other programs would calculate it again and get another light.

## Matching exposure

`Exposure = Exposure of the source + log2(light of the source ÷ light of the photo)`, where light is `shutter speed × ISO ÷ aperture²`.

- It assumes that all photos show the same light. It cannot know about a flash, a filter on the lens, or light that changed. The dialog says so.
- The result stops at ±5, the ends of the slider, and the dialog says when that happened.
- An ISO of 65535 counts as unknown, because cameras write it when the real one does not fit.
- The pictures are not measured. That would mean decoding every photo, and a dark dress would look like too little light.

## Undo

- It is kept until another file or folder is opened, or the notice is closed.
- It brings back the old values of the changed settings, not the old file. Ratings that were given since then stay.
- A photo is left alone if one of its copied settings was changed again.
- A sidecar that was made for the copy stays, without the copied settings.
