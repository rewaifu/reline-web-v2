## What it does

Reads images from a folder and feeds them into the pipeline. Tells them by their
extension: `.png`, `.jpg`, `.webp`, `.bmp`, `.tiff`, `.gif`, `.psd`. Skips the other files
and names them in the journal. Can walk nested folders and unpack archives.

## Parameters

- **Path to folder** (text field) — the folder with images on the runner's machine.
  Suggests folder entries while you type.
  - Starts with `/` — an absolute path, used as it is:
    `/content/drive/MyDrive/raws`.
  - Starts without `/` — a relative path, counted from the root folder of the runner.
    If that is `/content/drive/MyDrive`, `raws` is the same folder as
    `/content/drive/MyDrive/raws`.
- **Mode** (select) — how to read the images:
  - `rgb` — always colour, even if the file is greyscale.
  - `gray` — always greyscale, even if the file is colour. (Default)
  - `dynamic` — as is: greyscale stays greyscale, colour stays colour.
- **Recursive** (flag) — also read images in nested folders; off, nested folders
  are skipped. The output folder inside it and the numbered ones next to it
  (`raws/output`, `raws/output_1`…) are not read.
- **Unarchive** (flag) — before reading, unpack the archives of this folder, each into
  a folder of its name: `ch1.zip` into `ch1`. With a `ch1.rar` next to it the folders
  are called `ch1_zip` and `ch1_rar`. If such a folder is already there, the run stops
  with an error. Archives in nested folders and inside other archives are unpacked too.
  **Recursive** is always on with it, or the pages of the archives would not be read.
  Once all are unpacked, the archives are deleted; if one fails, the run stops and the
  archives stay.

## Notes

- The run does not start without this node. Nodes above the first reader do not run,
  and two readers in a row are an error: each one needs its own writer.
- The modes change the data itself: `rgb` turns greyscale into three channels,
  `gray` drops the colour of colour images, only `dynamic` keeps the original.
