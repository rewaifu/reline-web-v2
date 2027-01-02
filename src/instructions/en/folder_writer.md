## What it does

Writes the processed images into a folder.

## Parameters

- **Path to folder** (text field) — destination folder; created on write if it is
  not there yet. It cannot be the folder that the pages are read from.
  - Starts with `/` — an absolute path, used as it is:
    `/content/drive/MyDrive/raws/output`.
  - Starts without `/` — a relative path, counted from the root folder of the runner.
    If that is `/content/drive/MyDrive`, `raws/output` is the same folder as
    `/content/drive/MyDrive/raws/output`.
- **Format** (select) — how to save:
  - `png` — lossless (default).
  - `jpeg` — smaller files, with losses.
- **PSD** (switch) — after writing, compose a layered PSD per image into the
  `psd` subfolder: the processed file is the canvas (never scaled or clipped),
  the source file goes on top, fitted per the fit method. Off — no postprocess.
- **Delete processed files after PSD** (switch, shown while PSD is on) — files that
  got a PSD are deleted from the output folder. The source files stay.
- **Clean folder before run** (switch) — the output folder is emptied entirely
  before the run starts (a `cleandir` preprocessor), so stale files cannot mix
  with the new ones. With this switch and the next one off, files that are already in
  the folder stay, and the result goes next to it: to `output_1`, then to `output_2`
  and so on. A warning in the run journal names the folder.
- **Skip finished pages** (switch) — finish an interrupted run: the result goes to the
  same folder, and only the pages that are not there yet are processed. If the
  interrupted run wrote to `output_1`, enter this folder in the path. A finished page is
  known by its file name, so a page made with other settings or from another volume, but
  with the same name, counts as finished too. With PSD on, a page is finished even when
  only its PSD is left. This switch and the cleaning do not work together: turning one on
  turns the other off.
- **Fit method** (select next to the PSD switch) — how the source layer lands on the
  processed canvas (the canvas is always the processed file's size):
  - `original` — no scaling, centred; what does not fit is cropped.
  - `fit` — fit inside entirely, aspect kept.
  - `cover` — fill the canvas, aspect kept, excess cropped.
  - `stretch` — stretch exactly into the canvas, aspect ignored.
- **Source folder** (path field) — where to take the source files from: `png`, `jpg`,
  `webp`, `bmp` and `tiff` will do. The path is written the same way as for reading.

## Notes

- The run does not start without this node. Nodes below it do not run until there is a
  new reader, and two writers in a row are an error: each one needs its own reader.
- File names are kept as they were. Pages with one name get a double extension:
  in the `png` format `01.jpg` and `01.png` are saved as `01.jpg.png` and
  `01.png.png`.
- Nested folders repeat the input structure.
- PSD writes `.psd` into the `psd` subfolder next to the output and pairs
  processed files with source files by file name: matching names first, then
  leftovers from both sides in name order (`img2` before `img10`) — until one
  side runs out. Pages with one name need only one source file for all of them. Pages
  in the subfolder `ch1` need their source files in a subfolder of the same name. A
  page that is left without a source file gets no PSD, and the run journal says so.
