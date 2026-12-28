"""Exercise an isolated build in the runner's Chrome, without production data."""

import os
import secrets
import sqlite3
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request
from pathlib import Path

from playwright.sync_api import expect, sync_playwright


def select_date(page, value, field="Учебная дата"):
    months = ["январь", "февраль", "март", "апрель", "май", "июнь", "июль",
              "август", "сентябрь", "октябрь", "ноябрь", "декабрь"]
    page.get_by_role("button", name=field, exact=True).click()
    calendar = page.get_by_role("dialog", name=field, exact=True)
    calendar.get_by_role("button", name="Месяц и год").click()
    calendar.get_by_label("Год календаря").fill(value[:4])
    calendar.get_by_role("button", name=months[int(value[5:7]) - 1], exact=True).click()
    calendar.locator(f'button[data-date="{value}"]').click()
    expect(calendar).to_have_count(0)


def check_gateway(page, context, username, password):
    heading = page.get_by_role("heading", name="NYX", exact=True)
    expect(heading).to_be_visible()
    expect(page.get_by_text("Доступ выдаёт администратор.")).to_have_count(0)
    expect(page.get_by_role("button", name="Создать аккаунт")).to_have_count(0)
    user = page.get_by_label("Логин", exact=True)
    secret = page.get_by_label("Пароль", exact=True)
    submit = page.get_by_role("button", name="Войти", exact=True)
    word = page.locator('[for="gateway-username"]')
    form = page.locator(".gate-glass")
    page.evaluate("document.fonts.ready")
    for width, height in [(320, 650), (390, 844), (1024, 600), (1440, 900), (3440, 1440), (320, 300)]:
        page.set_viewport_size({"width": width, "height": height})
        assert page.evaluate("document.documentElement.scrollWidth") <= width
        assert heading.evaluate("h => h.scrollWidth <= h.clientWidth")
        card, title, action = [el.bounding_box() for el in (form, heading, submit)]
        assert card["width"] <= 440
        for box in (title, action):
            assert abs(box["x"] + box["width"]/2 - card["x"] - card["width"]/2) < 1
        for control in (user, secret, submit):
            control.scroll_into_view_if_needed()
            expect(control).to_be_in_viewport()
    page.set_viewport_size({"width": 390, "height": 844})
    page.emulate_media(reduced_motion="reduce")
    expect(form).to_have_css("animation-name", "none")
    expect(word).to_have_css("transition-duration", "0s")
    page.emulate_media(reduced_motion="no-preference")
    page.evaluate("document.getAnimations().filter(a=>a.effect.getTiming().iterations!==Infinity).map(a=>a.finish())")
    user.focus()
    expect(word).to_have_css("opacity", "1")
    user.fill("x")
    expect(word).to_have_css("font-size", "11px")
    user.fill("")
    expect(word).to_have_css("opacity", "1")
    expect(user).to_have_attribute("autocomplete", "username")
    expect(secret).to_have_attribute("autocomplete", "current-password")
    # Exercise Chrome's autofill rendering independently of saved personal credentials.
    cdp = context.new_cdp_session(page)
    cdp.send("DOM.enable")
    cdp.send("CSS.enable")
    root = cdp.send("DOM.getDocument")["root"]["nodeId"]
    node = cdp.send("DOM.querySelector", {"nodeId":root, "selector":"#gateway-username"})["nodeId"]
    cdp.send("CSS.forcePseudoState", {"nodeId":node,"forcedPseudoClasses":["autofill"]})
    expect(word).to_have_css("font-size", "11px")
    cdp.send("CSS.forcePseudoState", {"nodeId":node,"forcedPseudoClasses":[]})
    cdp.detach()
    user.evaluate("(el, value) => {el.value = value}", username)
    expect(word).to_have_css("font-size", "11px")
    secret.fill("invalid-browser-fixture")
    secret.press("Tab")
    expect(page.get_by_role("button", name="Показать пароль")).to_be_focused()
    secret.focus()
    secret.evaluate("el => el.setSelectionRange(2, 5)")
    eye = page.get_by_role("button", name="Показать пароль")
    box = eye.bounding_box()
    assert box["width"] >= 44 and box["height"] >= 44
    eye.click()
    expect(secret).to_be_focused()
    expect(secret).to_have_attribute("type", "text")
    assert secret.evaluate("el => [el.selectionStart, el.selectionEnd]") == [2,5]
    page.get_by_role("button", name="Скрыть пароль").click()
    expect(secret).to_have_attribute("type", "password")
    bounds = form.bounding_box()
    secret.press("Enter")
    expect(form.get_by_role("alert")).to_have_text("Проверь логин и пароль")
    expect(user).to_have_value(username)
    assert form.bounding_box() == bounds
    secret.fill(password)
    # Release the actual request after verifying pending and duplicate submits.
    requests = []
    page.route("**/api/login", lambda route: requests.append(route))
    secret.press("Enter")
    expect(form).to_have_attribute("aria-busy", "true")
    expect(form.get_by_role("button", name="Входим…")).to_be_disabled()
    form.evaluate("el => el.requestSubmit()")
    expect(form).to_be_visible()
    assert requests and len(requests) == 1
    requests[0].continue_()
    page.unroute("**/api/login")


def check_dictation(page):
    # Deterministic Web Speech events, no real microphone or external requests.
    field = page.get_by_label("Запрос к ассистенту")
    mic = page.get_by_role("button", name="Голосовой ввод", exact=True)
    page.evaluate("""() => {
      window.SpeechRecognition = undefined;
      window.webkitSpeechRecognition = class {
        start() {window.dictation = this; this.onstart()}
        emit(...texts) {this.onresult({results:texts.map(transcript=>[{transcript}])})}
        stop() {this.stopped = true}
        abort() {this.aborted = true}
      }
    }""")
    field.fill("Расскажи")
    mic.click()
    expect(page.locator(".nc-listening")).to_contain_text("Слушаю")
    assert page.evaluate("dictation.lang === 'ru-RU' && dictation.interimResults")
    page.evaluate("dictation.emit('про');dictation.emit('про','расписание')")
    expect(field).to_have_value("Расскажи про расписание")
    expect(page.get_by_role("button", name="Спросить", exact=True)).to_be_disabled()
    page.get_by_role("button",name="Отменить диктовку").click()
    expect(field).to_have_value("Расскажи")
    assert page.evaluate("dictation.aborted && !dictation.onresult")
    mic.click()
    page.evaluate("dictation.emit('про завтра')")
    page.get_by_role("button",name="Завершить диктовку").click()
    assert page.evaluate("dictation.stopped")
    page.evaluate("dictation.emit('про завтрашние занятия');dictation.onend()")
    expect(field).to_have_value("Расскажи про завтрашние занятия")
    expect(field).to_be_editable()
    expect(page.locator(".nc-question")).to_have_count(0)
    field.fill("Мой текст")
    for error, hint in [("not-allowed","Разреши доступ"), ("network","Проверь интернет"),("no-speech","Не расслышала")]:
        mic.click()
        page.evaluate("error=>dictation.onerror({error})",error)
        expect(field).to_have_value("Мой текст")
        expect(page.locator(".ny-chat footer")).to_contain_text(hint)
    mic.click()
    page.evaluate("dictation.emit('слова');window.dispatchEvent(new Event('pagehide'))")
    expect(field).to_have_value("Мой текст")
    assert page.evaluate("dictation.aborted")
    mic.click()
    page.evaluate("dictation.emit('с голоса');dictation.onend()")
    expect(field).to_have_value("Мой текст с голоса")
    field.fill("а" * 3497)
    mic.click()
    page.evaluate("dictation.emit('конец');dictation.onend()")
    expect(field).to_have_value("а" * 3497 + " ко")
    expect(page.locator(".ny-chat footer")).to_contain_text("3500")
    field.fill("Мой текст с голоса")
    page.evaluate("window.webkitSpeechRecognition=undefined")
    mic.click()
    expect(page.locator(".ny-chat footer")).to_contain_text("микрофон на клавиатуре")
    expect(field).to_have_value("Мой текст с голоса")
    field.fill("")


def check(page, context, origin, database):
    from hashlib import scrypt
    password = secrets.token_urlsafe(20)
    phrase = secrets.token_urlsafe(20)
    username = "browser-fixture"
    salt = secrets.token_bytes(16)
    encoded = salt.hex()+"."+scrypt(password.encode(),salt=salt,n=2**15,r=8,p=3,maxmem=64<<20).hex()
    with sqlite3.connect(database) as db:
        db.execute("INSERT INTO users(username,password,owner,admin,must_change) VALUES(?,?,1,1,1)", (username,encoded))
    errors = []
    sync_responses = []
    page.on(
        "response",
        lambda r: (
            sync_responses.append(r.status)
            if r.url.endswith("/api/offline/sync")
            else None
        ),
    )
    page.on("pageerror", lambda exc: errors.append(str(exc)))
    page.goto(origin + "/#/week")
    check_gateway(page, context, username, password)
    page.get_by_label("Временный пароль", exact=True).fill(password)
    page.get_by_label("Новый пароль", exact=True).fill(password)
    page.get_by_role("button", name="Сменить пароль").click()
    expect(page.get_by_role("status")).to_contain_text("отличаться")
    password = secrets.token_urlsafe(20)
    page.get_by_label("Новый пароль", exact=True).fill(password)
    page.get_by_role("button", name="Сменить пароль").click()
    cover = page.locator(".rq-cover")
    expect(cover).to_be_visible()

    for width, height in [(3440, 1440), (1280, 800), (390, 844), (320, 650)]:
        page.set_viewport_size({"width": width, "height": height})
        expect(cover).to_be_in_viewport()
        assert (
            page.evaluate("document.documentElement.scrollWidth") <= width
        ), f"Overflow at {width}px"
        center = page.locator(".rq-dock .ny-star").bounding_box()
        assert abs(center["x"] + center["width"] / 2 - width / 2) <= 1
        expect(page.locator(".desk-shortcuts, [data-panel=tasks]")).to_have_count(0)
        print(f"Verified dashboard at {width} × {height}", flush=True)

    # Two independent signed-in sessions see only the shared room here.
    with sqlite3.connect(database) as db:
        db.execute("""INSERT INTO users(username,password,owner,admin,must_change)
                    SELECT 'peer',password,0,0,0 FROM users WHERE username=?""", (username,))
    peer = context.browser.new_page(viewport={"width":390, "height":844})
    peer.goto(origin + "/account/#room")
    peer.get_by_label("Логин", exact=True).fill("peer")
    peer.get_by_label("Пароль", exact=True).fill(password)
    peer.get_by_role("button", name="Войти", exact=True).click()
    expect(peer.locator(".room-empty")).to_contain_text("Кто начнёт")
    peer.locator(".room-form textarea").fill("В какой аудитории встречаемся?")
    peer.locator(".room-send").click()
    expect(peer.locator(".room-msg")).to_have_count(1)
    page.reload()
    expect(page.locator(".room-launch b")).to_have_text("1")
    page.locator(".room-launch").click()
    expect(page.locator(".room-msg")).to_contain_text("В какой аудитории")
    page.locator(".room-person").click()
    expect(page.get_by_role("dialog")).to_contain_text("@peer")
    page.keyboard.press("Escape")
    page.locator(".room-content").click()
    page.get_by_role("button", name="🔥").click()
    expect(peer.locator(".room-votes")).to_contain_text("🔥 1")
    # Simulate the horizontal gesture on a narrow phone.
    rect = page.locator(".room-content").bounding_box()
    x, y = rect["x"] + rect["width"] - 8, rect["y"] + 10
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x - 76, y, steps=8)
    page.mouse.up()
    expect(page.locator(".room-context")).to_contain_text("В какой аудитории")
    expect(page.locator(".room-form textarea")).to_be_focused()
    expect(page.get_by_role("dialog")).to_have_count(0)
    page.locator(".room-form textarea").fill("В 27-й")
    page.locator(".room-send").click()
    expect(peer.locator(".room-msg")).to_have_count(2)
    expect(peer.locator(".room-quote")).to_contain_text("В какой аудитории")
    peer.locator(".room-msg .room-quote").click()
    expect(peer.get_by_role("dialog")).to_have_count(0)
    peer.locator(".room-content").last.click()
    expect(peer.get_by_role("button", name="Удалить", exact=True)).to_have_count(0)
    peer.keyboard.press("Escape")
    peer.locator(".room-content").first.click()
    peer.get_by_role("button", name="Удалить", exact=True).click()
    peer.get_by_role("button", name="Удалить для всех", exact=True).click()
    expect(page.locator(".room-msg")).to_have_count(1)
    expect(page.locator(".room-quote")).to_have_count(0)
    page.get_by_role("button", name="Позвать NYX").click()
    expect(page.locator(".room-form textarea")).to_have_value("@nyx ")
    expect(page.locator(".room-msg")).to_have_count(1)
    # The fixture has no provider. Only the author can see and retry a failed mention.
    page.locator(".room-form textarea").fill("@nyx привет")
    page.locator(".room-send").click()
    expect(page.locator(".room-retry")).to_contain_text("Повторить")
    expect(peer.locator(".room-msg")).to_have_count(2)
    expect(peer.locator(".room-retry")).to_have_count(0)
    with page.expect_response("**/api/room/retry") as retry:
        page.locator(".room-retry").click()
    assert retry.value.ok
    expect(page.locator(".room-msg")).to_have_count(2)
    peer.close()
    page.get_by_role("button", name="Назад", exact=True).click()
    expect(cover).to_be_visible()
    print("Verified shared chat, unread count, reply, deletion and mention", flush=True)

    page.set_viewport_size({"width": 1500, "height": 900})
    page.locator(".rq-assistant-toggle").click()
    panel = page.get_by_role("complementary", name="Ассистент")
    panel.get_by_label("Запрос к ассистенту").fill("Проверка отсутствующей модели")
    panel.get_by_role("button", name="Спросить").click()
    expect(panel.get_by_role("status")).to_contain_text("настроить ключ провайдера")
    panel.get_by_role("button", name="Закрыть панель").click()

    nav = page.get_by_role("navigation", name="Основная навигация")
    assert nav.get_by_role("button").all_text_contents() == [""] * 5
    for name in ["Расписание", "Журнал", "ИИ", "Аналитика", "Инструменты"]:
        expect(nav.get_by_role("button", name=name, exact=True)).to_be_visible()
    def tool(name):
        nav.get_by_role("button",name="Инструменты",exact=True).click()
        hub = page.locator(".launcher")
        if name == "Настройки":
            hub.get_by_role("button", name="Профиль", exact=True).click()
            page.get_by_role("button", name="Настройки приложения").click()
        else:
            hub.get_by_role("button", name=name, exact=True).click()
    tool("Достижения")
    with sqlite3.connect(database) as db:
        db.execute("""INSERT INTO achievements(user_id,badge,earned)
                    SELECT id,'iron','2026-01-01' FROM users WHERE username='peer'""")
    page.get_by_role("button", name="Олимп", exact=True).click()
    expect(page.locator(".ol-winner").filter(has_text="peer")).to_contain_text("200 XP")
    page.get_by_role("button", name="Легенды", exact=True).click()
    page.locator(".ol-winner").filter(has_text="peer").click()
    expect(page.get_by_role("dialog")).to_contain_text("@peer")
    page.keyboard.press("Escape")
    olympus = page.locator(".ol")
    olympus.get_by_role("button", name="Прогулы", exact=True).click()
    expect(olympus.locator(".ol-self")).to_contain_text("Только для меня")
    olympus.get_by_label("Период рейтинга").select_option("7")
    olympus.get_by_role("button", name="Участвовать").click()
    page.get_by_role("button", name="Показывать результаты").click()
    olympus.get_by_role("button", name="Участвую").click()
    page.get_by_role("button", name="Скрыть результаты").click()
    expect(olympus.locator(".ol-self")).to_contain_text("Только для меня")
    olympus.get_by_role("button", name="Оценки", exact=True).click()
    expect(olympus.locator(".ol-self")).to_contain_text("минимум 3 оценки")
    page.get_by_role("button", name="Коллекция", exact=True).click()
    medals = page.locator(".ach-item")
    expect(medals).to_have_count(24)
    medals.filter(has_text="Городская легенда").click()
    expect(page.get_by_role("dialog")).to_contain_text("минимум 5 пропусков")
    page.keyboard.press("Escape")
    page.locator(".ach-tabs").get_by_role("button", name="Секретные").click()
    expect(medals).to_have_count(4)
    expect(medals.filter(has_text="Тайна")).to_have_count(4)
    page.get_by_role("button", name="К инструментам", exact=True).click()
    expect(page.locator(".launcher")).to_be_visible()
    nav.get_by_role("button",name="ИИ",exact=True).click()
    page.get_by_role("button", name="Параметры чата").click()
    from datetime import datetime
    from zoneinfo import ZoneInfo
    month = datetime.now(ZoneInfo("Europe/Moscow")).strftime("%Y-%m")
    with sqlite3.connect(database) as db:
        db.execute("""INSERT INTO ai_usage(user_id,month,tokens)
                    SELECT id,?,CASE username WHEN 'peer' THEN 9876 ELSE 1234 END
                    FROM users WHERE username IN ('browser-fixture','peer')""", (month,))
    page.get_by_role("button", name="Использование ИИ", exact=True).click()
    usage = page.get_by_role("dialog", name="Использование ИИ")
    expect(usage.locator(".ny-ai-total strong")).to_have_text("1\u00a0234 токенов")
    expect(usage.locator(".ny-ai-months li")).to_have_count(6)
    expect(usage.locator("meter")).to_have_attribute("value", "1234")
    usage.get_by_role("button", name="Закрыть").click()
    page.get_by_role("button", name="Параметры чата").click()
    page.get_by_role("button", name="Учебная аналитика").click()
    page.get_by_role("button", name="Статистика ИИ").click()
    expect(usage.locator(".ny-ai-total strong")).to_have_text("1\u00a0234 токенов")
    page.keyboard.press("Escape")
    nav.get_by_role("button", name="ИИ", exact=True).click()
    page.get_by_role("button", name="Параметры чата").click()
    page.get_by_role("dialog", name="Параметры чата").get_by_role("button", name="Расписание", exact=True).click()
    expect(cover).to_be_visible()
    print("Verified actual AI usage, history and both shortcuts", flush=True)
    nav.get_by_role("button", name="ИИ", exact=True).click()
    page.get_by_role("button", name="Параметры чата").click()
    page.get_by_role("button", name="Модель и стиль").click()
    expect(page.get_by_role("dialog")).to_contain_text("пока нет доступных моделей")
    expect(page.get_by_role("dialog").get_by_role("button", name="Сохранить")).to_be_disabled()
    page.get_by_role("dialog").get_by_role("button", name="Закрыть").click()
    identity = page.get_by_role("button", name="Изменить имя ассистента")
    expect(identity).to_contain_text("Ассистент")
    identity.click()
    page.get_by_label("Имя ассистента", exact=True).fill("Луна")
    page.get_by_role("button", name="Сохранить имя").click()
    expect(identity).to_contain_text("Луна")
    page.reload()
    expect(identity).to_contain_text("Луна")
    identity.click()
    page.get_by_role("button", name="Вернуть стандартное имя").click()
    expect(identity).to_contain_text("Ассистент")
    expect(page.get_by_label("Запрос к ассистенту")).to_be_visible()
    check_dictation(page)
    suggestion = page.locator(".ny-prompts button").first
    prompt = suggestion.inner_text().strip()
    suggestion.click()
    expect(page.get_by_label("Запрос к ассистенту")).to_have_value(prompt)
    page.route("**/api/ai/ask", lambda r: r.fulfill(
        content_type="application/x-ndjson",
        body='{"type":"delta","text":"Тест"}\n{"type":"complete","answer":"Тестовый ответ","tools":[]}\n',
    ))
    page.get_by_role("button", name="Спросить", exact=True).click()
    expect(page.locator(".nc-question")).to_have_text(prompt)
    expect(page.locator(".nc-answer")).to_have_text("Тестовый ответ")
    expect(page.get_by_label("Запрос к ассистенту")).to_have_value("")
    page.unroute("**/api/ai/ask")
    # Real server replies without an external model.
    field = page.get_by_label("Запрос к ассистенту")
    send = page.get_by_role("button", name="Спросить", exact=True)
    field.fill("Создай задачу на завтра — проверить конспект")
    send.click()
    proposal = page.locator(".nc-proposal").last
    expect(proposal).to_contain_text("проверить конспект")
    proposal.get_by_role("button", name="Отклонить").click()
    expect(proposal).to_contain_text("Отклонено")
    field.fill("Запомни, что я готовлюсь по вечерам")
    send.click()
    proposal.get_by_role("button", name="Подтвердить").click()
    expect(proposal).to_contain_text("Применено")
    page.reload()
    expect(page.locator(".nc-settled")).to_have_count(2)
    expect(page.locator(".nc-decide")).to_have_count(0)
    proposal.get_by_role("button", name="К памяти").click()
    expect(page.get_by_role("dialog", name="Личная память")).to_contain_text("готовлюсь по вечерам")
    page.keyboard.press("Escape")
    field.fill("Расписание на 16 декабря 2026")
    send.click()
    expect(page.locator(".nc-slot").first).to_be_visible()
    print("Verified local assistant cards, approval, dismissal and persistent decisions", flush=True)
    nav.get_by_role("button",name="Расписание",exact=True).click()
    select_date(page, "2026-11-27")
    expect(page.locator(".rq-cover")).to_contain_text("27.11.2026")
    week = page.locator(".ny-week button")
    expect(week).to_have_count(7)
    # Day and week navigation must not accidentally activate the button below the finger.
    for selector, dx, expected in [
        (".rq-cover", -22, "27.11.2026"),
        (".rq-cover", -79, "28.11.2026"),
        (".rq-cover", 79, "27.11.2026"),
        (".ny-week", -83, "04.12.2026"),
        (".ny-week", 83, "27.11.2026"),
    ]:
        rect = page.locator(selector).bounding_box()
        x, y = rect["x"] + rect["width"] * .52, rect["y"] + rect["height"] * .5
        page.mouse.move(x, y)
        page.mouse.down()
        page.mouse.move(x + dx, y + 3, steps=7)
        page.mouse.up()
        expect(page.locator(".ny-day-label")).to_contain_text(expected)
        expect(page.locator("dialog[open]")).to_have_count(0)
    week.nth(2).click()
    expect(page.locator(".rq-cover")).to_contain_text("25.11.2026")
    # Keep week navigation available, but never let a failed day write to yesterday.
    page.route("**/api/workspace?day=2026-11-26*", lambda route: route.abort(), times=1)
    week.nth(2).press("ArrowRight")
    expect(page.locator(".rq-error")).to_be_visible()
    expect(page.locator(".ny-schedule")).to_have_js_property("inert", True)
    week.nth(3).press("ArrowLeft")
    expect(page.locator(".ny-schedule")).to_have_js_property("inert", False)
    expect(week.nth(2)).to_be_focused()
    expect(page.locator(".ny-pulse")).to_be_visible()
    row = page.locator(".ny-lesson").first
    expect(row.locator(".ny-room")).to_have_text("Каб. 8")
    row.click()
    detail = page.get_by_role("dialog")
    expect(detail).to_contain_text("Каб. 8")
    expect(detail).to_contain_text("09:00")
    page.keyboard.press("Escape")
    expect(page.get_by_role("button", name="Настроить обзор")).to_have_count(0)
    expect(page.locator("[data-panel]:not([data-panel=bells])")).to_have_count(0)
    # Keep the inspected date across views. A second tap on the home tab resets it.
    jump = page.get_by_role("button", name="Открыть журнал на выбранную дату")
    selected_day = page.locator('.calendar-body [aria-pressed="true"]')
    jump.click()
    expect(selected_day).to_have_attribute("data-date", "2026-11-25")
    page.locator(".cal-score").click()
    page.locator(".ny-view-stats").click()
    expect(page.get_by_role("heading", name="Аналитика", exact=True)).to_be_visible()
    expect(page.get_by_role("button", name="Месяц", exact=True)).to_have_attribute("aria-pressed", "true")
    jump.click()
    expect(selected_day).to_have_attribute("data-date", "2026-11-25")
    nav.get_by_role("button", name="Расписание", exact=True).click()
    expect(cover).to_contain_text("25.11.2026")
    nav.get_by_role("button", name="Расписание", exact=True).click()
    today = page.evaluate("new Intl.DateTimeFormat('ru-RU', {timeZone:'Europe/Moscow'}).format(new Date())")
    expect(page.locator(".rq-cover")).to_contain_text(today)
    select_date(page, "2026-11-27")
    nav.get_by_role("button", name="Аналитика", exact=True).click()
    page.get_by_role("button", name="Прогноз посещаемости", exact=True).click()
    page.get_by_text("Сравнить время ухода", exact=True).click()
    compare = page.locator("section").filter(
        has=page.get_by_role("heading", name="Оставаться на последнюю пару?")
    )
    expect(
        compare.get_by_role("heading", name="Пропустить последний урок")
    ).to_be_visible()
    options = compare.get_by_role("article")
    pair = options.filter(has=page.get_by_role("heading", name="Пропустить всю пару"))
    pair.get_by_role("button", name="Посмотреть прогноз").click()
    expect(page.locator(".nt-slots input[type='checkbox']:checked")).to_have_count(2)
    expect(page.locator(".nt-impact").first).to_contain_text("Без пропусков")
    page.keyboard.press("Escape")
    expect(page.get_by_role("dialog")).to_have_count(0)
    with sqlite3.connect(database) as db:
        assert (
            db.execute(
                "SELECT COUNT(*) FROM entries WHERE kind IN ('decision','attendance')"
            ).fetchone()[0]
            == 0
        )
    page.set_viewport_size({"width": 320, "height": 680})
    nav.get_by_role("button", name="Расписание", exact=True).click()
    select_date(page, "2020-11-27")
    expect(page.locator(".ny-day-label")).to_contain_text("27.11.2020")
    expect(page.locator(".ny-pulse strong")).to_have_text("Нет данных")
    page.locator(".mark-actions button").first.click()
    journal = page.locator(".rq-journal")
    first = journal.locator(".journal-row").first
    expect(page.locator(".cal-layout .ny-detail")).to_contain_text("27.11.2020")
    expect(page.locator(".ny-detail")).to_contain_text("09:00")
    page.route("**/api/changes", lambda route: route.abort(), times=1)
    absent = page.get_by_role("dialog").get_by_role("button", name="Пропуск")
    absent.click()
    expect(page.locator("dialog .ny-save-error")).to_be_visible()
    expect(first.locator("button[data-status]")).to_have_attribute("data-status","")
    absent.click()
    expect(first.locator("button[data-status]")).to_have_text("Пропуск")
    journal.get_by_role("button",name="Отменить отметку").click()
    expect(first.locator("button[data-status]")).to_have_attribute("data-status","")
    journal.get_by_role("button", name="Отметить день").click()
    picker = page.locator(".nt-picker")
    picker.get_by_role("button", name="Пропуск",exact=True).click()
    picker.get_by_role("button", name="Сохранить · 8").click()
    expect(journal.locator('button[data-status="absent"]')).to_have_count(8)
    journal.get_by_role("button",name="Отменить отметку").click()
    expect(journal.locator('button[data-status="absent"]')).to_have_count(0)
    journal.get_by_role("button", name="История",exact=True).click()
    expect(page.locator(".nt-history")).to_contain_text("Пропуск → Снято")
    page.keyboard.press("Escape")
    first.locator("button[data-status]").click()
    page.get_by_role("dialog").get_by_role("button", name="Пропуск").click()
    expect(first.locator("button[data-status]")).to_have_text("Пропуск")
    journal.get_by_role("button", name="Был на оставшихся").click()
    toast = page.locator(".ach-toast")
    expect(toast).to_contain_text("Физически здесь")
    toast.get_by_role("button").first.click()
    expect(medals.filter(has_text="Физически здесь")).to_have_attribute("data-earned", "true")
    nav.get_by_role("button", name="Журнал", exact=True).click()
    expect(journal.get_by_role("button", name="Был на оставшихся")).to_have_count(0)
    expect(first.locator("button[data-status]")).to_have_text("Пропуск")
    page.get_by_role("button", name="Журнал", exact=True).click()
    page.get_by_role("button", name="Поиск и команды").click()
    page.get_by_role("dialog").get_by_role("button", name="Отметить урок").click()
    expect(journal).to_be_visible()
    expect(journal.locator(".break-line")).to_have_count(0)
    calendar = page.get_by_role("region", name="Журнал посещаемости")
    expect(calendar.locator(".cal-totals b").nth(1)).to_have_text("1")
    expect(calendar.locator('[data-date="2020-11-27"]')).to_have_attribute("aria-pressed","true")
    expect(calendar.locator('[data-date="2020-11-27"] circle')).to_have_count(3)
    calendar.get_by_role("button",name="Как работает журнал").click()
    expect(page.get_by_role("dialog")).to_contain_text("полночь")
    page.keyboard.press("Escape")
    expect(calendar.locator(".calendar-body.month button")).to_have_count(30)
    calendar.get_by_role("button", name="Следующий месяц").click()
    expect(calendar.locator('[data-date="2020-12-31"]')).to_be_visible()
    calendar.get_by_role("button", name="Предыдущий месяц").click()
    calendar.locator('[data-date="2020-11-29"]').click()
    expect(journal).to_contain_text("нет уроков")
    calendar.locator(".cal-totals button").nth(1).click()
    expect(journal).to_contain_text("27 ноября")
    expect(calendar.locator(".cal-totals button").nth(1)).to_have_attribute("aria-pressed","true")
    first.locator("button[data-status]").click()
    page.get_by_role("dialog").get_by_role("button", name="Был",exact=True).click()
    expect(calendar.locator(".cal-filter")).to_have_count(0)
    expect(calendar.locator(".cal-totals b").nth(1)).to_have_text("0")
    journal.get_by_role("button",name="Отменить отметку").click()
    expect(calendar.locator(".cal-totals b").nth(1)).to_have_text("1")
    expect(calendar.locator(".cal-filter")).to_have_count(0)
    calendar.locator(".cal-score").click()
    report = page.get_by_role("dialog", name="Итоги месяца")
    expect(report).to_contain_text("Посещено")
    expect(report.locator(".cal-week")).to_have_count(6)
    report.locator(".cal-week").nth(4).click()
    expect(report).to_have_count(0)
    calendar.locator('[data-date="2020-11-27"]').click()
    expect(journal).to_be_visible()
    first.locator("button[data-status]").click()
    details = page.get_by_role("dialog")
    details.get_by_text("Записать отработку", exact=True).click()
    details.get_by_label("Затрачено минут, если известно").fill("25")
    details.get_by_role("button", name="Сохранить отработку").click()
    expect(first).to_contain_text("Отработано")
    expect(first.locator("button[data-status]")).to_have_text("Пропуск")
    first.locator("button[data-status]").click()
    details.get_by_text("Был часть урока", exact=True).click()
    details.get_by_label("Минут на уроке").fill("17")
    details.get_by_role("button", name="Сохранить минуты").click()
    expect(first).to_contain_text("На уроке 17 мин")
    journal.get_by_role("button", name="Отменить отметку").click()
    expect(first.locator("button[data-status]")).to_have_text("Пропуск")
    tool("Дисциплины")
    search = page.get_by_role("searchbox", name="Поиск по предмету или преподавателю")
    search.fill("несуществующий предмет")
    expect(page.locator(".dir-nothing")).to_be_visible()
    page.get_by_role("button", name="Сбросить фильтры").click()
    search.fill("метрология")
    expect(page.locator(".dir-grid .dir-card")).to_have_count(1)
    search.fill("")
    page.locator("button.rq-stat").first.click()
    forecast = page.get_by_role("dialog")
    assert forecast.evaluate("el => el.scrollWidth <= el.clientWidth + 1")
    assert page.evaluate("document.documentElement.scrollWidth") <= 320
    forecast.get_by_role("spinbutton").fill("10")
    slider = forecast.get_by_role("slider", name="Пропустить в сценарии")
    slider.focus()
    slider.press("End")
    expect(forecast).to_contain_text("Прогноз ниже цели")
    forecast.get_by_role("button", name="Правила и цель по предмету").click()
    form = page.get_by_role("dialog")
    form.get_by_label("Как учитывать опоздание").select_option("miss")
    form.get_by_role("button", name="Сохранить", exact=True).click()
    expect(form).to_have_count(0)
    page.locator("button.rq-stat").first.click()
    page.get_by_role("button", name="Правила и цель по предмету").click()
    expect(page.get_by_label("Как учитывать опоздание")).to_have_value("miss")
    page.get_by_role("button", name="Закрыть", exact=True).click()
    nav.get_by_role("button", name="Журнал",exact=True).click()
    nav.get_by_role("button", name="Аналитика", exact=True).click()
    stats = page.locator(".study-stats")
    expect(stats.locator(".na-summary")).to_contain_text("Посещено")
    stats.locator(".na-summary").click()
    expect(page.get_by_role("dialog")).to_contain_text("Минут на уроках")
    page.keyboard.press("Escape")
    stats.get_by_role("button", name="90 дней").click()
    expect(stats.locator(".na-chart button")).to_have_count(9)
    assert stats.locator(".na-chart button").evaluate_all(
        "buttons => buttons.every(b => b.offsetTop === buttons[0].offsetTop)"
    )
    stats.locator(".na-chart button").last.click()
    expect(stats.locator(".na-reading")).to_contain_text("Посещено")
    stats.locator(".na-metric button").last.click()
    expect(stats.locator(".na-reading")).to_contain_text("Посещаемость")
    chart = stats.locator(".na-chart").bounding_box()
    page.mouse.move(chart["x"] + chart["width"] * .05, chart["y"] + 30)
    page.mouse.down()
    expect(stats.locator(".na-chart button").first).to_have_attribute("aria-pressed", "true")
    expect(stats.locator(".na-reading")).to_be_disabled()
    page.mouse.move(chart["x"] + chart["width"] * .95, chart["y"] + 30, steps=8)
    page.mouse.up()
    expect(stats.locator(".na-chart button").last).to_have_attribute("aria-pressed", "true")
    stats.locator(".na-reading").click()
    expect(page.get_by_role("dialog").locator(".na-list button").first).to_be_visible()
    page.keyboard.press("Escape")
    stats.locator(".na-chart button").last.press("ArrowLeft")
    expect(stats.locator(".na-chart button").nth(7)).to_have_attribute("aria-pressed","true")
    stats.locator(".na-metric button").first.click()
    expect(stats.locator(".na-switch button")).to_have_text(["Предметы","Дни недели"])
    expect(stats.locator(".na-picker")).to_have_count(0)
    groups = stats.locator(".na-teacher")
    expect(groups).to_have_count(3)
    expect(groups.first.locator("h3")).to_have_text("Тест А.")
    expect(groups.first.locator("li")).to_have_count(2)
    expect(groups.first).to_contain_text("МДК 06.01")
    expect(groups.nth(1)).to_contain_text("История")
    expect(groups.last).to_contain_text("Ин. яз")
    expect(groups.last.locator("h3")).to_have_text("Преподаватель не указан")
    expect(groups.first.locator(".study-bars")).not_to_contain_text(" из ")
    groups.first.locator(".study-bars button").first.click()
    expect(page.locator(".na-result")).to_contain_text(" из ")
    expect(page.locator(".na-detail")).to_contain_text("Тест А.")
    page.locator(".na-profile").click()
    expect(form.get_by_label("Преподаватель", exact=True)).to_have_count(0)
    form.get_by_role("button", name="Сохранить", exact=True).click()
    expect(form).to_have_count(0)
    stats.get_by_role("button", name="Дни недели").click()
    stats.get_by_role("button", name="Пятница").click()
    expect(page.locator(".na-dates")).to_contain_text("Дней с пропусками")
    first_day = page.locator(".na-days button").first
    first_day.click()
    expect(first_day).to_have_attribute("aria-pressed","true")
    # Back dismisses the lesson first. Return to the exact analytics filter and position.
    scrolled = page.evaluate("window.scrollY")
    page.locator(".na-list button").first.click()
    expect(page.locator(".ny-detail")).to_be_visible()
    page.go_back()
    expect(page.get_by_role("dialog")).to_have_count(0)
    page.get_by_role("button", name="К аналитике", exact=True).click()
    expect(first_day).to_have_attribute("aria-pressed", "true")
    expect(stats.locator(".na-period button").last).to_have_attribute("aria-pressed", "true")
    expect(stats.locator(".na-chart button").nth(7)).to_have_attribute("aria-pressed", "true")
    assert abs(page.evaluate("window.scrollY") - scrolled) < 3
    page.keyboard.press("Escape")
    expect(stats.locator(".study-bars")).to_contain_text("Пятница")
    assert page.evaluate("document.documentElement.scrollWidth") <= 320
    stats.locator(".na-facts button").first.click()
    page.get_by_role("dialog").locator(".na-list button").first.click()
    mark = page.get_by_role("dialog")
    expect(mark.get_by_role("button", name="Пропуск", exact=True)).to_have_attribute("aria-pressed", "true")
    mark.get_by_role("button", name="Закрыть", exact=True).click()
    nav.get_by_role("button", name="Аналитика", exact=True).click()
    select_date(page, "2020-11-29")
    nav.get_by_role("button", name="Журнал",exact=True).click()
    expect(journal).to_contain_text("нет уроков")
    select_date(page, "2090-11-27")
    if journal.locator(".journal-row").count():
        expect(journal.locator(".mark-actions button").first).to_be_disabled()
    page.get_by_role("button", name="Поиск и команды").click()
    palette = page.get_by_role("dialog", name="Поиск и команды")
    expect(page.locator(".study-links")).to_have_count(0)
    expect(palette).not_to_contain_text("Материалы")
    palette.get_by_role("searchbox").fill("Новая задача")
    palette.get_by_role("button", name="Новая задача").click()
    editor = page.locator("dialog.rq-modal[open]")
    expect(editor).to_be_visible()
    select_date(page, "2026-12-07", "Срок")
    expect(editor.get_by_role("button", name="Срок", exact=True)).to_contain_text("дек")
    title = editor.get_by_label("Название", exact=True)
    title.fill("Сохранить после обрыва связи")
    page.route("**/api/changes", lambda route: route.abort(), times=1)
    editor.get_by_role("button", name="Сохранить", exact=True).click()
    expect(editor.get_by_role("alert")).to_contain_text("Связь")
    expect(title).to_have_value("Сохранить после обрыва связи")
    # Write succeeds but its follow-up GET fails. Retrying must not write twice.
    page.route("**/api/workspace?*", lambda route: route.abort(), times=1)
    editor.get_by_role("button", name="Сохранить", exact=True).click()
    expect(editor.get_by_role("alert")).to_contain_text("Изменения сохранены")
    editor.get_by_role("button", name="Обновить данные").click()
    expect(editor).to_have_count(0)
    select_date(page, "2026-11-27")
    page.set_viewport_size({"width": 1500, "height": 900})
    nav.get_by_role("button",name="Инструменты",exact=True).click()
    expect(page.locator(".launcher")).not_to_contain_text("Материалы")
    expect(page.locator(".launcher")).not_to_contain_text("заметки")
    hub = page.locator(".launcher")
    for retired in ["Сценарии","Учёт времени","Общий чат","Настройки"]:
        expect(hub.get_by_role("button",name=retired,exact=True)).to_have_count(0)
    expect(hub.locator(".nt-tile")).to_have_count(4)
    for width,height in [(320,660),(360,746),(390,844),(1500,900)]:
        page.set_viewport_size({"width":width,"height":height})
        expect(hub.locator(".nt-tile").last).to_be_in_viewport()
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth")
        assert hub.evaluate("el=>el.getBoundingClientRect().bottom < document.querySelector('.rq-dock').getBoundingClientRect().top")
    hub.get_by_role("button",name="Настроить избранное").click()
    hub.get_by_role("button",name="Дорога").click()
    hub.get_by_role("button",name="Готово",exact=True).click()
    expect(hub.locator(".nt-tile").first).to_have_attribute("data-tool","transit")
    page.reload()
    expect(hub.locator(".nt-tile").first).to_have_attribute("data-tool","transit")
    for name in ["Уведомления","Задачи","Дорога"]:
        tool(name)
    tool("Настройки")
    page.get_by_role("button", name="Управление доступом и расписанием").click()
    expect(page.get_by_role("heading",name="Аккаунты",exact=True)).to_be_visible()
    reader = context.new_page()
    reader.goto(origin + "/account/#academy")
    select_date(reader, "2020-11-27")
    journal_rows = reader.locator(".rq-journal .journal-row")
    expect(journal_rows).to_have_count(8)
    page.bring_to_front()
    select_date(page, "2020-11-27", "Дата изменения расписания")
    schedule = page.locator(".schedule-editor")
    first_slot = schedule.locator("fieldset details").first
    first_slot.locator("summary").click()
    first_slot.get_by_role("button", name="Перенести на другую дату").click()
    move = page.get_by_role("dialog", name="Перенести занятие")
    move.get_by_label("Объём переноса").select_option("pair")
    select_date(page, "2020-11-29", "Новая дата переноса")
    move.get_by_label("Пара на новой дате").select_option("10:50")
    move.get_by_role("button",name="Проверить перенос").click()
    expect(move.get_by_role("status")).to_contain_text("11:55")
    confirm_move = move.get_by_role("button", name="Подтвердить перенос для группы")
    for width, height in [(3440, 1440), (1024, 640), (390, 844), (320, 650)]:
        page.set_viewport_size({"width": width, "height": height})
        assert move.evaluate("el => el.scrollWidth <= el.clientWidth + 1"), f"Move dialog at {width}px"
        assert page.evaluate("document.documentElement.scrollWidth") <= width, f"Schedule editor at {width}px"
        confirm_move.scroll_into_view_if_needed()
        expect(confirm_move).to_be_in_viewport()
    confirm_move.click()
    expect(move).to_have_count(0)
    reader.bring_to_front()
    reader.evaluate("window.dispatchEvent(new Event('focus'))")
    expect(journal_rows).to_have_count(6)
    page.bring_to_front()
    schedule.get_by_text("История изменений", exact=True).click()
    schedule.get_by_role("button",name="Отменить перенос",exact=True).click()
    schedule.get_by_role("button",name="Подтвердить отмену на обеих датах").click()
    expect(schedule.get_by_role("status")).to_contain_text("Перенос отменён на обеих датах")
    reader.bring_to_front()
    reader.evaluate("window.dispatchEvent(new Event('focus'))")
    expect(journal_rows).to_have_count(8)
    reader.close()
    page.bring_to_front()
    page.set_viewport_size({"width": 1500, "height": 900})
    tool("Дорога")
    expect(page.get_by_role("heading", name="Импорт рейсов")).to_have_count(0)
    page.get_by_label("До учёбы, мин").fill("24")
    page.get_by_label("Домой, мин").fill("33")
    page.get_by_role("button", name="Сохранить маршрут").click()
    expect(page.get_by_text("Маршрут сохранён")).to_be_visible()
    page.get_by_label("Время выхода домой").fill("16:00")
    expect(page.get_by_text("16:33", exact=True)).to_be_visible()
    nav.get_by_role("button", name="Расписание", exact=True).click()
    select_date(page, "2020-11-27")
    expect(page.locator(".home-route, .mini-total, .risk-row")).to_have_count(0)
    expect(page.locator("[data-panel=bells]")).to_be_visible()
    tool("Настройки")
    expect(page.get_by_text("Цветовая тема")).to_have_count(0)
    expect(page.get_by_label("Текущий пароль")).to_have_count(0)
    page.get_by_label("Период статистики по умолчанию").select_option("7")
    page.get_by_role("button", name="Сохранить настройки").click()
    expect(page.get_by_role("status").filter(has_text="Настройки сохранены")).to_be_visible()
    page.reload()
    expect(page.get_by_label("Период статистики по умолчанию")).to_have_value("7")
    page.get_by_role("button",name="Мой профиль").click()
    page.get_by_role("button",name="Редактировать",exact=True).click()
    page.get_by_label("Ник",exact=True).fill("Алекс")
    page.get_by_label("О себе",exact=True).fill("Собираю зачёты")
    page.get_by_role("button",name="Сохранить профиль").click()
    expect(page.locator(".pf-card")).to_contain_text("Алекс")
    page.reload()
    expect(page.locator(".pf-card")).to_contain_text("Собираю зачёты")
    expect(page.locator(".pf-card")).to_contain_text("@"+username)
    nav.get_by_role("button", name="Журнал", exact=True).click()
    nav.get_by_role("button", name="Аналитика", exact=True).click()
    expect(page.get_by_role("button", name="7 дней", exact=True)).to_have_attribute("aria-pressed", "true")
    stats.get_by_role("button", name="Оценки", exact=True).click()
    expect(stats.locator(".na-grades")).to_be_visible()
    tool("Настройки")
    page.locator(".pf-list summary").filter(has_text="Офлайн-доступ").click()
    page.get_by_label("Фраза офлайн-доступа").fill(phrase)
    page.get_by_role("button", name="Сохранить на устройстве").click()
    expect(page.get_by_text("Черновиков на устройстве · 0")).to_be_visible()
    page.wait_for_function(
        "navigator.serviceWorker.controller?.scriptURL.endsWith('/account/worker.js')"
    )

    # Simulate a cold start in the train. Only cached shell assets and encrypted data exist.
    context.set_offline(True)
    page.reload(wait_until="domcontentloaded")
    page.get_by_label("Фраза офлайн-доступа").fill(phrase)
    page.get_by_role("button", name="Открыть сохранённую копию").click()
    page.get_by_label("Задача в офлайн-черновики").fill(
        "Уникальная задача для проверки"
    )
    page.get_by_role("button", name="Записать", exact=True).click()
    expect(page.get_by_text("Черновиков на устройстве · 1")).to_be_visible()
    context.set_offline(False)
    expect(nav).to_be_visible()
    tool("Настройки")
    page.locator(".pf-list summary").filter(has_text="Офлайн-доступ").click()
    expect(page.get_by_text("Черновиков на устройстве · 0")).to_be_visible()
    assert sync_responses == [200], sync_responses
    page.get_by_role("button", name="Синхронизировать", exact=True).click()
    expect(page.get_by_text("Копия и черновики синхронизированы")).to_be_visible()
    with sqlite3.connect(database) as db:
        rows = db.execute(
            "SELECT json_extract(body,'$.title') FROM entries WHERE kind='task'"
        ).fetchall()
        assert sorted(rows) == [("Сохранить после обрыва связи",), ("Уникальная задача для проверки",)], rows
    tool("Профиль")
    expect(page.locator(".ns-profile-overview")).to_contain_text("Посещаемость")
    expect(page.locator(".ns-rank")).to_contain_text("Достижения")
    page.get_by_role("button",name="Выйти из аккаунта").click()
    page.get_by_role("button", name="Выйти", exact=True).click()
    expect(page.get_by_role("heading", name="NYX")).to_be_visible()
    page.get_by_label("Логин", exact=True).fill(username)
    page.get_by_label("Пароль", exact=True).fill(password)
    page.get_by_role("button", name="Войти", exact=True).click()
    nav.get_by_role("button", name="Расписание", exact=True).click()
    expect(cover).to_be_visible()
    page.reload()
    expect(cover).to_be_visible()
    # Moscow wall time jumps across a break while the page is suspended.
    page.clock.set_fixed_time("2026-11-27T06:44:59Z")
    nav.get_by_role("button", name="Расписание", exact=True).click()
    face = page.locator(".lesson-hero .clock-face")
    expect(face).to_have_text("0:01")
    expect(page.locator(".ny-clock-track")).to_be_visible()
    page.clock.set_fixed_time("2026-11-27T06:45:00Z")
    page.evaluate("window.dispatchEvent(new Event('pageshow'))")
    expect(face).to_have_text("10:00")
    page.evaluate("document.fonts.ready")
    timer_width = face.bounding_box()["width"]
    page.clock.set_fixed_time("2026-11-27T06:45:01Z")
    page.evaluate("window.dispatchEvent(new Event('pageshow'))")
    expect(face).to_have_text("9:59")
    assert abs(face.bounding_box()["width"] - timer_width) <= 1
    face.click()
    timeline = page.get_by_role("dialog", name="Шкала дня")
    expect(timeline.locator(".slot-gap.now")).to_contain_text("ещё 10 мин")
    timeline.locator(".slot").first.click()
    expect(page.get_by_role("dialog").locator(".ny-detail")).to_contain_text("09:00")
    page.keyboard.press("Escape")
    nav.get_by_role("button", name="Расписание", exact=True).click()
    page.clock.set_fixed_time("2026-11-27T06:55:00Z")
    page.evaluate("document.dispatchEvent(new Event('visibilitychange'))")
    expect(face).to_have_text("45:00")
    page.clock.set_fixed_time("2026-11-27T18:00:00Z")
    page.evaluate("window.dispatchEvent(new Event('pageshow'))")
    end = cover.locator(".ny-end strong")
    expect(end).to_have_text("Пары закончились")
    assert end.evaluate('el=>Math.abs(el.getBoundingClientRect().x + el.offsetWidth/2 - innerWidth/2) < 1')
    page.clock.set_fixed_time("2026-11-27T21:00:00Z")
    page.evaluate("window.dispatchEvent(new Event('pageshow'))")
    expect(face).to_have_count(0)
    assert not errors, errors
    print(
        "Verified first login, private navigation, unavailable AI, offline cold start, automatic sync, logout and session restore"
    )


def main():
    origin = "http://127.0.0.1:18741"
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    with tempfile.TemporaryDirectory() as temp:
        database = str(Path(temp) / "acceptance.sqlite3")
        env = {
            **{k: v for k, v in os.environ.items() if not k.startswith("SHAY_")},
            "REQUIEM_DB": database,
            "REQUIEM_ORIGIN": origin,
            "NYX_SUBJECT_TEACHERS": '{"mdk0601":"Тест А.","history":"Тест Б.","mdk0401":"Тест А."}',
        }
        server = subprocess.Popen(
            [
                sys.executable,
                "-m",
                "uvicorn",
                "server.main:app",
                "--host",
                "127.0.0.1",
                "--port",
                "18741",
                "--no-access-log",
            ],
            env=env,
        )
        try:
            for _ in range(100):
                if server.poll() is not None:
                    raise RuntimeError("Fixture server stopped")
                try:
                    with opener.open(origin + "/health", timeout=1):
                        break
                except OSError:
                    time.sleep(0.1)
            else:
                raise RuntimeError("Fixture server did not start")
            with sync_playwright() as playwright:
                binary = os.environ.get("TEST_CHROME_BIN")
                browser = playwright.chromium.launch(executable_path=binary) if binary else playwright.chromium.launch(channel="chrome")
                try:
                    context = browser.new_context(
                        viewport={"width": 1440, "height": 900}
                    )
                    page = context.new_page()
                    expect.set_options(timeout=12_000)
                    check(page, context, origin, database)
                finally:
                    browser.close()
        finally:
            server.terminate()
            server.wait(timeout=10)


if __name__ == "__main__":
    main()
