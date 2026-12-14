from PIL import Image
from PIL.ExifTags import TAGS

SELECTED_TAGS = [
    "Make",
    "Model",
    "Software",
    "DateTime",
    "ExifImageWidth",
    "ExifImageHeight",
    "Orientation",
    "ColorSpace",
]

EXIF_IFD_TAG = 0x8769


def _normalize_value(value):
    if value is None:
        return None
    if isinstance(value, bytes):
        return value.decode("utf-8", errors="ignore").strip("\x00 ").strip() or None
    if isinstance(value, (int, float)):
        return value
    text = str(value).strip("\x00 ").strip()
    return text or None


def extract_metadata(image_source):
    """Extract selected EXIF tags from an image path or file-like object."""
    metadata = {tag: None for tag in SELECTED_TAGS}

    with Image.open(image_source) as image:
        exif_data = image.getexif()
        if not exif_data:
            return metadata

        for tag_id, value in exif_data.items():
            tag = TAGS.get(tag_id, tag_id)
            if tag in metadata:
                metadata[tag] = _normalize_value(value)

        exif_ifd = exif_data.get_ifd(EXIF_IFD_TAG)
        if exif_ifd:
            for tag_id, value in exif_ifd.items():
                tag = TAGS.get(tag_id, tag_id)
                if tag in metadata and metadata[tag] is None:
                    metadata[tag] = _normalize_value(value)
                elif tag == "DateTimeOriginal" and metadata["DateTime"] is None:
                    metadata["DateTime"] = _normalize_value(value)

    return metadata
