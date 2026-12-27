"""User-scoped DPAPI. Never fall back to plaintext."""
import base64
import ctypes as ct
from ctypes import wintypes as wt


class Blob(ct.Structure):
    _fields_ = [("length", wt.DWORD), ("data", ct.c_void_p)]


def _transform(data, context, protect):
    source = ct.create_string_buffer(data)
    salt = ct.create_string_buffer(context.encode("utf8"))
    src = Blob(len(data), ct.addressof(source))
    entropy = Blob(len(salt), ct.addressof(salt))
    out = Blob()
    dll = ct.WinDLL("crypt32", use_last_error=True)
    fn = dll.CryptProtectData if protect else dll.CryptUnprotectData
    if not fn(ct.byref(src), None, ct.byref(entropy), None, None, 1, ct.byref(out)):
        raise ct.WinError(ct.get_last_error())
    try:
        return ct.string_at(out.data, out.length)
    finally:
        ct.memset(out.data, 0, out.length)
        ct.windll.kernel32.LocalFree(ct.c_void_p(out.data))


def unseal(value, context):
    return _transform(base64.b64decode(value, validate=True), context, False).decode()


def seal(token, context):
    value = base64.b64encode(_transform(token.encode(), context, True)).decode()
    if unseal(value, context) != token:
        raise OSError("Не удалось проверить сохранение токена")
    return value
