# Carnations Studio – Photo Branding & Editing Tool

A private, offline web application for **Carnations – The Pre-School**.
Upload photos, edit each photo (crop, rotate, light, colour), put the school logo at the top and the contact banner at the bottom, then save the finished photos to a folder, as one ZIP, or one photo at a time.

- No install. No login. No database. No paid API. No internet connection needed.
- Photos are processed **only in your browser**. Nothing is uploaded to any server.
- Works in **Google Chrome** on Windows 10 / 11 (and in Edge or Firefox).

---

## 1. How to run the app

1. Extract the ZIP file (for example to `C:\Carnations-Studio`).
2. Open the folder `Carnations-Studio`.
3. Double-click **`index.html`**. It opens in your default browser (Chrome is best).
4. That is all. The app runs offline.

Tip: if you want it to open in Chrome, right-click `index.html` → **Open with** → **Google Chrome**.

> You can also serve the folder with any local web server, but this is not needed.
> Do **not** publish or deploy the folder to a hosting service.

### Folder contents

```
Carnations-Studio/
├── index.html            The application page
├── README.md             This file
├── css/
│   └── styles.css        All styles (light theme, red and yellow accents)
├── js/
│   ├── branding.js       Photo edits (crop, rotate, light) + layout and drawing
│   ├── zip.js            ZIP file writer (no dependencies)
│   ├── assets-data.js    The two default branding images embedded as data URLs
│   └── app.js            Interface logic: upload, editor, settings, batch, export
└── assets/
    ├── logo.png          Carnations school logo (transparent background)
    └── banner.png        Carnations contact banner
```

## 2. How to use the app

1. **Upload Photos** – Drag and drop photos onto the page, or click **Choose photos**.
   You can add 1 photo or 100+ photos at once. JPG, PNG, WEBP, BMP and GIF are accepted.
   Photos can have any size and any aspect ratio.
   Click a photo in the list to select it. Use the × button to remove one photo, or **Clear all**.
2. **Branding Settings** – Choose the logo position, size, margin and transparency, and the banner size and placement. Switch **Top logo** and **Bottom footer** on or off. You can also load **your own logo and your own footer** (for example for another school). Choose JPEG or PNG and the JPEG quality. **Reset to default settings** restores the defaults.
3. **Preview & Edit** – The preview shows the selected photo exactly as it will be exported. Switch photos with the list, the arrow buttons (← →), or the keyboard arrows. Use the side panel:
   - **Crop** tab: aspect ratio, crop position (drag the photo in the preview, or use the arrow pad; ● re-centres), rotate left/right 90°, straighten, zoom.
   - **Light** tab: **Auto enhance**, Brightness, Exposure, Contrast, Highlights, Shadows, Vignette, Saturation and Warmth.
   - **Copy edit** / **Paste** / **Paste to all**: reuse the edits of one photo on other photos.
   - **Reset crop & light** clears the crop and light values. **Use the all-photo settings for this photo** removes a photo's own settings.
4. **Batch Processing** – Click **Process All Photos** once. Every photo is branded with its own edits (or with the shared settings). A progress bar and a status badge on each photo show the progress. You can cancel at any time; click **Process All Photos** again to continue.
5. **Export Photos** – **Save all photos to a folder…** asks you to pick a folder and writes every finished photo into it. **Download ZIP** makes one ZIP file in your Downloads folder. **Save this photo…** saves only the selected photo.

If you change a setting after processing, only the affected photos are marked pending again. Click **Process All Photos** again before exporting.

### All photos or one photo?

The **Apply changes to** buttons (in step 2 and in the editor panel) choose where your edits go:

- **All photos** – every change goes to every photo, including photos that have their own edits. This is the normal way to brand a whole batch.
- **This photo only** – every change goes only to the selected photo. That photo gets a small **Own edit** tag in the list. Other photos keep the all-photo settings.

You can mix both. For example: set the default logo and footer for all photos, then select one photo, choose **This photo only**, and give it a different logo, footer, crop or light. To reuse that look, click **Copy edit**, select another photo and click **Paste** (or **Paste to all**).

### Your own logo and footer

In step 2, click **Use my own** under **Top logo** or **Bottom footer** and pick an image.

- A PNG with a clear (transparent) background works best for a logo.
- Keep a footer wide and short, like the default Carnations banner.
- **Use default** puts the Carnations image back.
- With **This photo only** selected, your own image is used for that photo only. This lets different photos use different schools' logos and footers.
- Your own images stay in the app until you close the browser tab. Nothing is saved to disk.

## 3. Default settings

| Setting | Default | Notes |
| --- | --- | --- |
| Top logo | Shown | Switch off to leave the top of the photo clean |
| Logo position | Top centre | Top left / Top centre / Top right |
| Logo size | 26% | Logo width as a share of the photo width |
| Logo margin | 4% | Distance from the top edge and side edges |
| Logo transparency | 100% | 100% = fully solid |
| Bottom footer | Shown | Switch off to leave the bottom of the photo clean |
| Banner size | 100% | Banner width as a share of the photo width |
| Banner placement | On the photo | "Below the photo" adds the banner under the photo instead |
| File format | JPEG | JPEG or PNG |
| JPEG quality | 95% | 70% – 100% |
| Crop | Original | No crop, no rotation, zoom 100%, straighten 0°, crop position centred |
| Light / Colour | 0 | All sliders start at 0 (Vignette at 0) |

## 4. How photos are processed

- Without crop or rotation, the photo keeps its **original dimensions** and **aspect ratio**. It is never stretched.
- The logo and the banner are scaled by their own aspect ratio, so they never look squashed.
- **On the photo** puts the banner over the bottom edge (original dimensions kept). **Below the photo** adds the banner under the photo, so nothing is covered.
- **Crop tab**: an aspect ratio crops the photo. After you pick a ratio, the preview shows the crop frame. **Drag the photo in the preview** with the mouse, or use the arrow buttons, to choose which part of the photo stays in the frame. **Zoom** makes the crop smaller (closer). **Rotate** turns the photo by 90°. **Straighten** tilts the photo and zooms a little so no empty corners show. Rotating or choosing “Original” puts the crop position back in the centre.
- **Light tab**: the sliders change the photo pixels before the logo and banner are added. **Auto enhance** looks at the photo and sets the sliders for you; you can still drag them afterwards.
- The live preview and the exported file use the same drawing code. On-screen the preview is scaled down for speed; very small differences in the soft edges of the logo are possible and cannot be seen with the eye.
- Exports are named `<original name>_carnations.jpg` (or `.png`). If two photos have the same name, the second gets ` (2)` before the extension.
- The ZIP file is named `carnations-branded-<count>-photos-<date>.zip`.

## 5. Supported files and limits

- Input: JPG, JPEG, PNG, WEBP, BMP, GIF, AVIF. HEIC / HEIF from some phones is not supported by Chrome; convert those photos to JPG first.
- Output: JPEG or PNG. JPEG is encoded at high quality (default 95%). PNG is lossless.
- "Save all photos to a folder" and "Save this photo…" use the browser's file dialogs. Chrome and Edge support them. If a browser does not, the app says so: use **Download ZIP** instead (and "Save this photo…" falls back to a normal download).
- Crop shapes come from the listed aspect ratios; there is no free-hand crop box. You can drag the photo, or use the arrow buttons, to choose which part of the photo stays in the frame.
- Very large photos (above about 268 megapixels, including crop or rotation) cannot be exported by the browser. Such a photo is marked **Failed** and the others still process.
- Editing full-size photos (light sliders, crop) needs more memory and time than branding alone. For 100+ large photos, process in groups of about 50 if your computer is low on memory.
- The Light tab has no "Relight" or "Background" tools. Those need AI models and an internet connection, which this offline tool does not use.

## 6. Privacy

- The app loads no external scripts, fonts, images or trackers.
- Photos never leave your computer. All processing happens in the browser tab.
- Closing the tab removes the photos, your own logo/footer images and the copied edit. Exported files stay in the folder or Downloads folder you chose.

## 7. Troubleshooting

- **The page looks unstyled** – Make sure the `css`, `js` and `assets` folders are next to `index.html`.
- **A photo shows "Failed"** – Hover over **Failed** to read the reason. Common reasons: the file is not a real image, or it is too large for the browser.
- **The folder dialog did not open** – Use Chrome or Edge, and use **Download ZIP** if the browser blocks the folder dialog.
- **The ZIP download did not start** – Check the browser's download bar or your Downloads folder. Chrome may ask for permission to download multiple files; allow it.
- **Paste is greyed out** – Click **Copy edit** on a photo first.
- **A photo did not change after I edited it** – Check the **Apply changes to** buttons: you may be in **All photos** or **This photo only** mode. Also click **Process All Photos** again before exporting; changed photos are marked pending.
- **"Use default" is greyed out** – That image is already the default Carnations image.
