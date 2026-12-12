"""动态内容机器翻译接口（只用于显示，见 backend/content_translation.py）。"""

from fastapi import APIRouter

from backend.content_translation import TranslateRequest, TranslateResponse, translate_texts

router = APIRouter(prefix="/api/translate", tags=["Translate"])


@router.post("", response_model=TranslateResponse)
async def translate(request: TranslateRequest) -> TranslateResponse:
    return await translate_texts(request)
