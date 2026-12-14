"""Share Profile: стрічка постів (#229), створення і видалення поста (#232).

Фото зберігаються в backend/uploads/posts і віддаються за адресою /uploads/posts/<файл>.
Пости заблокованих користувачів і видалені адміном (is_deleted = 1) у стрічку не потрапляють.
"""
import uuid
from pathlib import Path

from fastapi import APIRouter, File, Form, HTTPException, Query, UploadFile

from common import get_user_or_404
from database import get_connection

router = APIRouter(prefix="/posts", tags=["Share Profile"])

UPLOAD_DIR = Path(__file__).resolve().parent / "uploads" / "posts"
MAX_PHOTO_BYTES = 5 * 1024 * 1024
MAX_DESCRIPTION = 500
# перші байти файлу → розширення (перевіряємо сам файл, а не лише його назву)
PHOTO_SIGNATURES = {
    b"\xff\xd8\xff": ".jpg",
    b"\x89PNG\r\n\x1a\n": ".png",
}


def _photo_extension(content: bytes):
    for signature, ext in PHOTO_SIGNATURES.items():
        if content.startswith(signature):
            return ext
    if content[:4] == b"RIFF" and content[8:12] == b"WEBP":
        return ".webp"
    return None


@router.get("")
def get_feed(page: int = Query(1, ge=1), limit: int = Query(10, ge=1, le=50)):
    conn = get_connection()
    try:
        rows = conn.execute(
            """
            SELECT p.id, p.image_url, p.description, p.created_at,
                   u.id AS author_id, u.username AS author_name
            FROM posts p JOIN users u ON u.id = p.user_id
            WHERE p.is_deleted = 0 AND u.is_blocked = 0
            ORDER BY p.created_at DESC, p.id DESC
            LIMIT ? OFFSET ?
            """,
            (limit + 1, (page - 1) * limit),
        ).fetchall()
    finally:
        conn.close()

    posts = [
        {
            "id": row["id"],
            "image_url": row["image_url"],
            "description": row["description"],
            "created_at": row["created_at"],
            "author": {
                "id": row["author_id"],
                "name": row["author_name"],
                # окремих аватарок у застосунку немає, тому іконка — перша літера імені
                "icon": row["author_name"][:1].upper(),
            },
        }
        for row in rows[:limit]
    ]
    return {"page": page, "limit": limit, "has_more": len(rows) > limit, "posts": posts}


@router.post("", status_code=201)
async def create_post(
    user_id: int,
    photo: UploadFile | None = File(None),
    description: str = Form(""),
):
    conn = get_connection()
    try:
        user = get_user_or_404(conn, user_id)
        if user["is_blocked"]:
            raise HTTPException(status_code=403, detail="Твій акаунт заблоковано")

        if photo is None:
            raise HTTPException(status_code=422, detail="Додай фото")
        description = description.strip()
        if len(description) > MAX_DESCRIPTION:
            raise HTTPException(status_code=422, detail="Опис — до 500 символів")

        content = await photo.read(MAX_PHOTO_BYTES + 1)
        if len(content) > MAX_PHOTO_BYTES:
            raise HTTPException(status_code=422, detail="Фото має бути до 5 МБ")
        ext = _photo_extension(content)
        if ext is None:
            raise HTTPException(status_code=422, detail="Фото має бути у форматі JPG, PNG або WEBP")

        UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
        filename = f"{uuid.uuid4().hex}{ext}"
        (UPLOAD_DIR / filename).write_bytes(content)

        cursor = conn.execute(
            "INSERT INTO posts (user_id, image_url, description) VALUES (?, ?, ?)",
            (user_id, f"/uploads/posts/{filename}", description),
        )
        conn.commit()
        return {"message": "Пост опубліковано", "post_id": cursor.lastrowid,
                "image_url": f"/uploads/posts/{filename}"}
    finally:
        conn.close()


@router.delete("/{post_id}")
def delete_post(post_id: int, user_id: int):
    conn = get_connection()
    try:
        get_user_or_404(conn, user_id)
        post = conn.execute(
            "SELECT user_id, image_url FROM posts WHERE id = ? AND is_deleted = 0", (post_id,)
        ).fetchone()
        if post is None:
            raise HTTPException(status_code=404, detail="Пост не знайдено")
        if post["user_id"] != user_id:
            raise HTTPException(status_code=403, detail="Видалити пост може лише його автор")

        conn.execute("DELETE FROM posts WHERE id = ?", (post_id,))
        conn.commit()
    finally:
        conn.close()

    photo = UPLOAD_DIR / Path(post["image_url"]).name
    photo.unlink(missing_ok=True)
    return {"message": "Пост видалено", "post_id": post_id}
