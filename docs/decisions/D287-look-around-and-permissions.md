## 2026-12-24 — D287: Look around takes a 360 photo, a panorama or a wide photo and says which; our own pages may ask for the camera, microphone and place

- **Decision (#137).** A product can have up to 6 **places to look around**, by link like its photos, set on its page in the Catalogue. Each is a full 360 photo, a phone panorama (half way round) or a wide photo, and the guest is told which. A wide photo is never called 360°.
  - Guests drag, use the arrow keys, or tap **Tilt to look**. **Open in the headset** shows only in a browser that has one (WebXR VR: Meta Quest, Apple Vision Pro).
  - The viewer and the big photo load only when a place is tapped, with no 3D library. When a browser can't draw it, or the photo's host won't share its pixels, the flat photo scrolls sideways.
  - Until #50, the seed uses the stock photos already there, as wide photos. A phone panorama is enough to start; a 360 camera and a shoot are quoted first and paid from 82Brands profit.
- **Decision (#705).** The `Permissions-Policy` header says `(self)` for the camera, microphone and geolocation. It said `()` on every page, which blocked **Near me**, **Tell me when I arrive** and the talk microphone in Chrome without asking the guest. Pages inside ours still can't ask, and the browser still asks the person, after a tap (D37). Payment stays `()`.
- **Why:** #137 asked for a look at a venue before booking, inside the page's speed budget. No 360 photos exist yet, so the feature must be honest and useful with ordinary ones.
- **Replaces:** The header D27's baseline set.
