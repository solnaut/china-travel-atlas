import io
import sys

from PIL import Image, ImageCms, ImageOps


MAX_EDGE = 700

with Image.open(io.BytesIO(sys.stdin.buffer.read())) as original:
    if original.width * original.height > 25_000_000 or getattr(original, "is_animated", False):
        raise ValueError("Expected a single image of at most 25 megapixels")
    original.load()
    if "--keep-webp" in sys.argv and original.format == "WEBP" and max(original.size) <= MAX_EDGE:
        sys.exit(0)

    image = ImageOps.exif_transpose(original)
    alpha = image.convert("RGBA").getchannel("A") if "A" in image.mode or "transparency" in image.info else None
    profile = image.info.get("icc_profile")
    if profile:
        color = image if image.mode in ("RGB", "CMYK", "L", "LAB") else image.convert("RGB")
        try:
            image = ImageCms.profileToProfile(color, io.BytesIO(profile), ImageCms.createProfile("sRGB"), outputMode="RGB")
        except (ImageCms.PyCMSError, OSError):
            image = image.convert("RGB")
    else:
        image = image.convert("RGB")
    if alpha is not None:
        image.putalpha(alpha)
    image.thumbnail((MAX_EDGE, MAX_EDGE), Image.Resampling.LANCZOS)
    image.info.clear()
    image.save(sys.stdout.buffer, format="WEBP", quality=80, method=6)
