from datetime import date
from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

Text = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=4000)
]
Title = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=180)
]
Clock = Annotated[str, StringConstraints(pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d$")]
Minute = Annotated[int, Field(ge=0, le=1440)]
Percent = Annotated[int, Field(ge=0, le=100)]
Level = Annotated[int, Field(ge=1, le=5)]
Mark = Literal["present", "absent", "late", "excused", "partial"]


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Attendance(Model):
    date: date
    start: Clock
    subject: Title
    status: Mark
    minutes_present: Annotated[int, Field(gt=0, lt=1440)] | None = None
    end: Clock
    teacher: str = Field(default="", max_length=120)


class Makeup(Model):
    lesson_date: date
    start: Clock
    subject: Title
    date: date
    minutes: Minute | None = None


class Subject(Model):
    subject: Title
    teacher: str = Field(default="", max_length=120)
    target: Percent = 80
    reserve: int = Field(default=1, ge=0, le=250)
    remaining: int | None = Field(default=None, ge=0, le=5000)
    unit: Literal["lesson", "minute"] = "lesson"
    late_rule: Literal["credit", "miss", "omit"] = "credit"
    excused_rule: Literal["credit", "miss", "omit"] = "omit"
    partial_rule: Literal["recorded", "credit", "miss", "omit"] = "recorded"
    required: bool = False
    mastery: Level = 3
    importance: Level = 3
    makeup: Minute = 30
    goal_grade: Level = 4


class Honors(Model):
    """Self-reported counts from the diploma supplement. Excludes day-to-day marks."""
    fives: int = Field(ge=0, le=999)
    fours: int = Field(ge=0, le=999)
    lower: int = Field(ge=0, le=999)
    left: int = Field(ge=0, le=999)
    gia: int = Field(ge=0, le=99)
    gia_status: Literal["pending", "excellent", "other"]

    @model_validator(mode="after")
    def check_gia(self):
        if not self.gia and self.gia_status != "pending":
            raise ValueError("Укажи число оценок ГИА")
        return self


class GradeAttempt(Model):
    date: date
    grade: Annotated[int, Field(ge=2, le=5)]


class Grade(Model):
    subject: Title
    date: date
    grade: Annotated[int, Field(ge=2, le=5)]
    title: Title
    work: str = Field(default="", pattern=r"^(?:[A-Za-z0-9_.:-]{1,100})?$")
    previous: list[GradeAttempt] = Field(default_factory=list, max_length=500)


class Observation(Model):
    teacher: Title
    date: date
    subject: Title
    outcome: Literal["none", "remark", "makeup", "debt", "material", "other"]
    note: str = Field(default="", max_length=4000)


class Task(Model):
    title: Title
    subject: str = Field(default="", max_length=120)
    category: Literal[
        "homework", "practice", "exam", "course", "debt", "personal", "reminder"
    ] = "homework"
    due: date
    priority: Level = 3
    minutes: Minute = 30
    repeat_days: Annotated[int, Field(ge=0, le=365)] = 0
    spent: Minute = 0
    done: bool = False
    note: str = Field(default="", max_length=4000)
    stage: Literal["todo", "doing", "ready", "defense", "revise", "submitted"] = "todo"
    # Exact lesson origin is independent of the due date. Old tasks stay unlinked.
    lesson: str = Field(default="", pattern=r"^(?:|[0-9]{4}-[0-9]{2}-[0-9]{2}\.(?:[01][0-9]|2[0-3]):[0-5][0-9])$")
    portable: bool = False
    depends: str = Field(default="", max_length=80)
    link: str = Field(default="", max_length=1500, pattern=r"^(?:$|https?://\S+)$")

    @model_validator(mode="after")
    def progress(self):
        # Older clients, reminders and assistant actions only send done.
        if self.lesson:
            date.fromisoformat(self.lesson[:10])
            if not self.subject:
                raise ValueError("Для связи с уроком выбери предмет")
        if self.done:
            self.stage = "submitted"
        elif self.stage == "submitted":
            if "done" in self.model_fields_set:
                self.stage = "todo"
            else:
                self.done = True
        return self


class Commute(Model):
    mode: Literal["duration", "scheduled"]
    ready_minutes: int = Field(default=0, ge=0, le=240)
    inbound_minutes: Minute | None = None
    outbound_minutes: Minute | None = None

    @model_validator(mode="after")
    def require_duration(self):
        if self.mode == "duration" and None in (self.inbound_minutes, self.outbound_minutes):
            raise ValueError("Укажи длительность для обоих направлений")
        return self


class Travel(Model):
    station: Title = "Остановка у места учёбы"
    destination: Title = "Остановка у дома"
    metro: Minute = 0
    walk: Minute = 0
    cushion: Minute = 0
    boarding: Minute = 0
    last_mile: Minute | None = None

    @model_validator(mode="after")
    def check_buffer(self):
        if self.boarding > self.cushion:
            raise ValueError("Запас до отправления должен покрывать начало посадки")
        return self


class Trip(Model):
    date: date
    direction: Literal["out", "in"] = "out"
    number: Title
    departure: Clock
    arrival: Clock
    overnight: bool = False
    cancelled: bool = False
    delay: Minute = 0

    @model_validator(mode="after")
    def check_times(self):
        if (self.arrival <= self.departure) != self.overnight:
            raise ValueError("Уточни дату прибытия и переход через полночь")
        return self


class Ledger(Model):
    date: date
    start: Clock
    end: Clock
    category: Literal[
        "sleep",
        "class",
        "travel",
        "wait",
        "gap",
        "homework",
        "self",
        "makeup",
        "project",
        "rest",
        "free",
        "other",
    ]
    note: str = Field(default="", max_length=500)

    @model_validator(mode="after")
    def order(self):
        if self.start >= self.end:
            raise ValueError(
                "Конец должен быть позже начала. Ночную запись раздели в полночь."
            )
        return self


class Strategy(Model):
    title: Title
    target: Percent = 80
    reserve: int = Field(default=1, ge=0, le=50)
    time_weight: Level = 3
    risk_weight: Level = 3
    recovery_weight: Level = 3
    grade_weight: Level = 3
    attendance_weight: Level = 3
    travel_weight: Level = 3
    waiting_weight: Level = 3
    debt_weight: Level = 3
    comfort_weight: Level = 3
    rest_weight: Level = 3
    self_weight: Level = 3
    protect_required: bool = True
    protect_debts: bool = True


class Critical(Model):
    date: date
    start: Clock
    title: Title


class Memory(Model):
    title: Title
    category: Literal["fact", "personal", "observation", "strategy", "episode"]
    text: Text
    source: Title
    confidence: Percent = 100
    active: bool = True


class Note(Model):
    lesson: str = Field(default="", pattern=r"^(?:|[0-9]{4}-[0-9]{2}-[0-9]{2}\.(?:[01][0-9]|2[0-3]):[0-5][0-9])$")

    title: Title
    subject: str = Field(default="", max_length=120)
    text: str = Field(default="", max_length=32000)
    link: str = Field(
        default="", max_length=1500, pattern=r"^(?:$|(?:https?://|obsidian://)\S+)$"
    )


    @model_validator(mode="after")
    def origin(self):
        if self.lesson:
            date.fromisoformat(self.lesson[:10])
            if not self.subject:
                raise ValueError("Для связи с уроком выбери предмет")
        return self


class Pulse(Model):
    date: date
    sleep: Annotated[float, Field(ge=0, le=24)]
    fatigue: Level
    note: str = Field(default="", max_length=500)


class Layout(Model):
    context: Literal["auto", "Dawn", "Execution", "Departure", "Nocturne"] = "auto"
    order: list[Literal["bells", "travel", "risks", "tasks", "plan", "tomorrow"]] = (
        Field(max_length=6)
    )
    wide: list[str] = Field(default_factory=list, max_length=6)
    hidden: list[str] = Field(default_factory=list, max_length=6)
    strategy: str = Field(default="Balance", max_length=80)


class Decision(Model):
    date: date
    starts: list[Clock] = Field(max_length=24)
    algorithm: str = Field(max_length=32)
    estimate: int | None = None
    actual: int | None = Field(default=None, ge=-1440, le=1440)
    note: str = Field(default="", max_length=1000)


class AssistantProfile(Model):
    name: str = Field(min_length=1, max_length=32, pattern=r"^[\p{L}\p{N}][\p{L}\p{M}\p{N} .’'_-]*$")


class ChatSettings(Model):
    provider: Literal["openai", "gemini", "openrouter"] = "openai"
    model: Title
    style: Literal["Shay", "Analyst"] = "Shay"
    prompt: str = Field(default="", max_length=2000)


MODELS = dict(
    attendance=Attendance,
    makeup=Makeup,
    subject=Subject,
    grade=Grade,
    honors=Honors,
    observation=Observation,
    task=Task,
    commute=Commute,
    travel=Travel,
    trip=Trip,
    ledger=Ledger,
    strategy=Strategy,
    critical=Critical,
    memory=Memory,
    note=Note,
    pulse=Pulse,
    layout=Layout,
    decision=Decision,
    chat_settings=ChatSettings,
    assistant_profile=AssistantProfile,
)


class Rule(Model):
    title: Title
    when: Literal["morning", "departure", "deadline", "evening"]
    at: Clock = "05:40"
    lead: Annotated[int, Field(ge=0, le=180)] = 15
    enabled: bool = True
    quiet_start: Clock = "22:00"
    quiet_end: Clock = "05:30"
    weekdays_only: bool = True
    require_lessons: bool = False
    require_debts: bool = False
    condition_mode: Literal["AND", "OR"] = "AND"


MODELS["rule"] = Rule


class Teacher(Model):
    teacher: Title
    control: Level = 3
    demand: Level = 3
    makeup_difficulty: Level = 3
    independent: bool = True
    tests: str = Field(default="", max_length=300)
    note: str = Field(default="", max_length=4000)


MODELS["teacher"] = Teacher


class PulseFlags(Model):
    light: Percent = 65
    glass: Percent = 55
    amoled: bool = False
    theme: Literal["classic", "forest", "ocean", "graphite", "amethyst", "ember"] = "classic"
    accent: str = Field(default="", pattern=r"^(?:#[0-9a-fA-F]{6})?$")
    text_size: Literal["normal", "large"] = "normal"
    stats_days: Literal[7, 28, 90] = 28
    workload_lab: bool = False
    daily_hints: bool = True
    model_hints: bool = False
    compact: bool = False
    reduced_motion: bool = False


MODELS["workshop"] = PulseFlags


class Term(Model):
    title: Title
    start: date
    end: date

    @model_validator(mode="after")
    def order(self):
        span = (self.end - self.start).days
        if not 0 <= span <= 366:
            raise ValueError("Семестр длится до одного года")
        return self


MODELS["term"] = Term


class Placement(Model):
    shift: Literal["", "1", "2"] = ""
    days: list[Literal["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"]] = Field(default_factory=list, max_length=7)
    start: Clock | None = None
    end: Clock | None = None
    since: date = date(2027, 1, 12)
    until: date | None = None
    title: str = Field(default="", max_length=100)
    to_site: Annotated[int, Field(ge=0, le=720)] | None = None
    from_site: Annotated[int, Field(ge=0, le=720)] | None = None
    route_note: str = Field(default="", max_length=160)
    rail: bool = False
    ready_minutes: int = Field(default=0, ge=0, le=240)
    home_minutes: int | None = Field(default=None, ge=0, le=300)
    site_minutes: int | None = Field(default=None, ge=0, le=300)
    margin: int = Field(default=20, ge=0, le=180)
    boarding: int = Field(default=15, ge=0, le=180)

    @model_validator(mode="after")
    def check_plan(self):
        if self.rail and (self.home_minutes is None or self.site_minutes is None):
            raise ValueError("Укажи оба участка пути до станции")
        if self.rail and self.boarding > self.margin:
            raise ValueError("Запас должен покрывать время посадки")
        if self.end and (not self.start or self.start >= self.end):
            raise ValueError("Проверь время начала и окончания смены")
        if self.since < date(2027, 1, 12) or self.until and self.until < self.since:
            raise ValueError("Проверь даты практики")
        if self.start and not self.shift:
            raise ValueError("Выбери смену для указанного времени")
        return self


MODELS["placement"] = Placement


class ShiftLog(Model):
    """A personal diary entry, independent of academic attendance and grades."""
    date: date
    status: Literal["present", "absent", "excused"]
    commute_minutes: Minute | None = None
    worked_minutes: int | None = Field(default=None, ge=1, le=1440)
    work: str = Field(default="", max_length=2000)

    @model_validator(mode="after")
    def check_route(self):
        if self.status != "present" and self.worked_minutes is not None:
            raise ValueError("Часы можно указать только для посещённой смены")
        if self.status != "present" and self.commute_minutes is not None:
            raise ValueError("Время в пути можно записать для посещённой смены")
        return self


MODELS["shift_log"] = ShiftLog


class ShiftRide(Model):
    """Override for one date and direction only. Never changes the timetable."""
    date: date
    direction: Literal["in", "out"]
    trip: str = Field(pattern=r"^[A-Za-z0-9_.:-]{1,100}$")
    after: int | None = Field(default=None, ge=-1440, le=2160)


MODELS["shift_ride"] = ShiftRide


class RideAlarm(Model):
    date: date
    direction: Literal["in", "out"]
    number: Title


MODELS["ride_alarm"] = RideAlarm
