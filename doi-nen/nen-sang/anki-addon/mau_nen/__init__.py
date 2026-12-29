"""Tô giao diện Anki: Rosé Pine Dawn (sáng) / Everforest Dark (tối).

Chỉ thay bảng màu; Anki vẫn tự chọn sáng/tối theo Windows. Màu mặt thẻ nằm trong CSS loại thẻ.
Nếu bản Anki mới làm hỏng add-on, Anki quay về màu mặc định và lỗi được in ra console.
Gỡ: Tools > Add-ons > chọn add-on này > Delete.
"""

import traceback

# tên màu của Anki: (sáng, tối)
MAU = {
    "FG": ("#575279", "#d3c6aa"),
    "FG_SUBTLE": ("#726d8c", "#9da9a0"),
    "FG_DISABLED": ("#9893a5", "#7a8478"),
    "FG_FAINT": ("#bfbbc4", "#56635f"),
    "FG_LINK": ("#286983", "#7fbbb3"),
    "CANVAS": ("#faf4ed", "#2d353b"),
    "CANVAS_ELEVATED": ("#fffaf3", "#343f44"),
    "CANVAS_INSET": ("#fffaf3", "#2d353b"),
    "CANVAS_OVERLAY": ("#fffaf3", "#343f44"),
    "CANVAS_CODE": ("#fffaf3", "#272e33"),
    "CANVAS_GLASS": ("rgba(255, 250, 243, 0.4)", "rgba(52, 63, 68, 0.4)"),
    "BORDER": ("#cecacd", "#475258"),
    "BORDER_SUBTLE": ("#dfdad9", "#3d484d"),
    "BORDER_STRONG": ("#9893a5", "#7a8478"),
    "BORDER_FOCUS": ("#56949f", "#a7c080"),
    "BUTTON_BG": ("#f4ede8", "#3d484d"),
    "BUTTON_GRADIENT_START": ("#fffaf3", "#414b50"),
    "BUTTON_GRADIENT_END": ("#f4ede8", "#3d484d"),
    "BUTTON_HOVER_BORDER": ("#9893a5", "#859289"),
    "BUTTON_DISABLED": ("rgba(223, 218, 217, 0.5)", "rgba(71, 82, 88, 0.5)"),
    # nút chính có chữ trắng nên nền phải đủ đậm
    "BUTTON_PRIMARY_BG": ("#286983", "#48654f"),
    "BUTTON_PRIMARY_GRADIENT_START": ("#35758d", "#547349"),
    "BUTTON_PRIMARY_GRADIENT_END": ("#286983", "#48654f"),
    "BUTTON_PRIMARY_DISABLED": ("#86b3bb", "#6f8f63"),
    "SCROLLBAR_BG": ("#dfdad9", "#475258"),
    "SCROLLBAR_BG_HOVER": ("#cecacd", "#56635f"),
    "SCROLLBAR_BG_ACTIVE": ("#bfbbc4", "#7a8478"),
    "SHADOW": ("#cecacd", "#232a2e"),
    "SHADOW_INSET": ("#9893a5", "#232a2e"),
    "SHADOW_SUBTLE": ("#bfbbc4", "#343f44"),
    "SHADOW_FOCUS": ("#56949f", "#a7c080"),
    "ACCENT_CARD": ("#56949f", "#7fbbb3"),
    "ACCENT_NOTE": ("#5f8a50", "#a7c080"),
    "ACCENT_DANGER": ("#b4637a", "#e67e80"),
    "STATE_NEW": ("#286983", "#7fbbb3"),
    "STATE_LEARN": ("#b4637a", "#e67e80"),
    "STATE_REVIEW": ("#4c7540", "#a7c080"),
    "STATE_BURIED": ("#a0650f", "#a98c54"),
    "STATE_SUSPENDED": ("#ea9d34", "#dbbc7f"),
    "STATE_MARKED": ("#907aa9", "#d699b6"),
    "HIGHLIGHT_BG": ("rgba(86, 148, 159, 0.35)", "rgba(127, 187, 179, 0.35)"),
    "HIGHLIGHT_FG": ("#423e5e", "#e9dfc6"),
    "SELECTED_BG": ("rgba(206, 202, 205, 0.5)", "rgba(127, 187, 179, 0.35)"),
    "SELECTED_FG": ("#423e5e", "#e9dfc6"),
}


def _css() -> str:
    def khoi(i: int) -> str:
        return "".join(f"--{k.lower().replace('_', '-')}:{v[i]};" for k, v in MAU.items())

    # trang mới của Anki lấy màu chữ/nền từ biến Bootstrap
    bs = "--bs-body-color:var(--fg);--bs-body-bg:var(--canvas);--bs-link-color:var(--fg-link);"
    return f"html:root{{{khoi(0)}{bs}}}html:root.night-mode{{{khoi(1)}{bs}}}"


CSS = _css()


def _trang_web(content, context) -> None:
    content.head += f'<style id="mau-nen">{CSS}</style>'


def _trang_moi(webview) -> None:
    webview.eval(
        "(function(){if(document.getElementById('mau-nen'))return;"
        "const s=document.createElement('style');s.id='mau-nen';"
        f"s.textContent={CSS!r};document.head.appendChild(s);}})();"
    )


def _cai() -> None:
    from aqt import colors, gui_hooks, mw
    from aqt.theme import theme_manager

    for ten, (sang, toi) in MAU.items():
        goc = getattr(colors, ten, None)
        if isinstance(goc, dict):
            goc["light"], goc["dark"] = sang, toi

    gui_hooks.webview_will_set_content.append(_trang_web)
    gui_hooks.webview_did_inject_style_into_page.append(_trang_moi)

    # Anki đã tô xong bằng màu gốc trước khi nạp add-on nên phải tô lại
    theme_manager._update_stat_colors()
    theme_manager._apply_palette(mw.app)
    theme_manager._apply_style(mw.app)
    gui_hooks.theme_did_change()


try:
    _cai()
except Exception:
    traceback.print_exc()
