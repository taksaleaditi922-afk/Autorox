"""GarageBabu booking feed v1: FastAPI example.

Run:  pip install -r requirements.txt
      GARAGEBABU_FEED_KEY=<long random key> uvicorn main:app --port 4200
Then: GET http://localhost:4200/garagebabu/bookings   (header: Authorization: Bearer <key>)

Replace find_bookings() and to_feed_booking() with your own database and fields.
"""
from __future__ import annotations

import hashlib
import hmac
import math
import os
from datetime import datetime, timezone
from typing import Literal, Optional

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Response
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

FEED_KEY = os.environ.get("GARAGEBABU_FEED_KEY", "")
if len(FEED_KEY) < 32:
    raise SystemExit("Set GARAGEBABU_FEED_KEY to a random key of at least 32 characters, e.g. `openssl rand -hex 24`.")
MAX_PER_PAGE = 100


# ---------------------------------------------------------------------------
# The feed format (GarageBabu booking feed v1)
# ---------------------------------------------------------------------------
class Slot(BaseModel):
    dateTime: Optional[str] = None  # ISO 8601 with offset
    mode: str = ""                  # pickup, walk-in, doorstep ...


class Customer(BaseModel):
    name: str = ""
    phone: str = ""
    email: str = ""
    address: str = ""
    city: str = ""
    state: str = ""
    pincode: str = ""


class Location(BaseModel):
    address: str = ""
    details: str = ""
    lat: Optional[float] = None
    lng: Optional[float] = None


class Vehicle(BaseModel):
    registrationNumber: str = ""
    make: str = ""
    model: str = ""
    fuelType: str = ""
    year: Optional[int] = None
    label: str = ""


class Item(BaseModel):
    name: str
    category: str = ""
    kind: Literal["service", "membership", "other"] = "service"
    sku: str = ""
    qty: float = 1
    total: float = 0


class Totals(BaseModel):
    subtotal: float = 0
    discount: float = 0
    tax: float = 0
    total: float = 0
    currency: str = "INR"


class Payment(BaseModel):
    method: str = ""
    title: str = ""
    paid: bool = False
    transactionId: str = ""


class Booking(BaseModel):
    id: str
    number: str = ""
    status: str                      # new | confirmed | completed | cancelled
    createdAt: Optional[str] = None
    modifiedAt: str                  # must change whenever the booking changes
    url: str = ""
    booking: Slot = Field(default_factory=Slot)
    customer: Customer
    location: Location = Field(default_factory=Location)
    vehicle: Vehicle = Field(default_factory=Vehicle)
    items: list[Item] = Field(default_factory=list)
    totals: Totals = Field(default_factory=Totals)
    payment: Payment = Field(default_factory=Payment)
    note: str = ""


class Feed(BaseModel):
    version: int = 1
    page: int
    perPage: int
    total: int
    totalPages: int
    nextSince: Optional[str] = None
    bookings: list[Booking]


# ---------------------------------------------------------------------------
# Your data. This sample keeps bookings in memory; use your database instead.
# ---------------------------------------------------------------------------
SAMPLE = [
    {"id": "SVC-2001", "status": "confirmed", "created_at": "2026-12-20T09:10:00+05:30", "updated_at": "2026-12-20T09:12:00+05:30",
     "slot": "2026-12-31T10:30:00+05:30", "mode": "pickup", "customer_name": "Ravi Kumar", "mobile": "9800000001",
     "reg_no": "MH02AB1234", "make": "Maruti Suzuki", "model": "Swift", "fuel": "Petrol",
     "services": [{"title": "General service", "price": 3499}], "total": 3499, "payment": "cod", "paid": False},
    {"id": "SVC-2002", "status": "new", "created_at": "2026-12-21T11:00:00+05:30", "updated_at": "2026-12-21T11:00:00+05:30",
     "slot": "2027-01-02T16:00:00+05:30", "mode": "walk-in", "customer_name": "Anita Shah", "mobile": "9800000002",
     "reg_no": "MH04CD5678", "make": "Hyundai", "model": "i20", "fuel": "Diesel",
     "services": [{"title": "AC gas top-up", "price": 1299}, {"title": "Car wash", "price": 399}], "total": 1698, "payment": "upi", "paid": True},
    {"id": "SVC-2003", "status": "cancelled", "created_at": "2026-12-21T12:30:00+05:30", "updated_at": "2026-12-22T08:00:00+05:30",
     "slot": "2026-12-23T09:00:00+05:30", "mode": "pickup", "customer_name": "Imran Shaikh", "mobile": "9800000003",
     "reg_no": "", "make": "Tata", "model": "Nexon", "fuel": "Electric",
     "services": [{"title": "Brake pad replacement", "price": 2499}], "total": 2499, "payment": "cod", "paid": False},
    {"id": "SVC-2004", "status": "completed", "created_at": "2026-12-22T10:00:00+05:30", "updated_at": "2026-12-24T18:45:00+05:30",
     "slot": "2026-12-24T11:00:00+05:30", "mode": "doorstep", "customer_name": "Priya Nair", "mobile": "9800000004",
     "reg_no": "MH01EF9012", "make": "Honda", "model": "City", "fuel": "Petrol",
     "services": [{"title": "Battery replacement", "price": 5200}], "total": 5200, "payment": "card", "paid": True},
    {"id": "SVC-2005", "status": "confirmed", "created_at": "2026-12-28T15:20:00+05:30", "updated_at": "2026-12-29T10:05:00+05:30",
     "slot": "2027-01-03T12:00:00+05:30", "mode": "pickup", "customer_name": "Suresh Patil", "mobile": "9800000005",
     "reg_no": "MH43GH3456", "make": "Mahindra", "model": "XUV700", "fuel": "Diesel",
     "services": [{"title": "Wheel alignment", "price": 899}], "total": 899, "payment": "cod", "paid": False},
]


def find_bookings(since: Optional[datetime], offset: int, limit: int) -> tuple[list[dict], int]:
    """Bookings with updated_at >= since, oldest change first (ties broken by id), one page.

    SQLAlchemy:
        q = select(BookingRow).order_by(BookingRow.updated_at, BookingRow.id)
        if since: q = q.where(BookingRow.updated_at >= since)
        rows = session.scalars(q.offset(offset).limit(limit)).all()

    Index (updated_at, id) so this stays fast. Keep cancelled bookings in the
    results: that is how GarageBabu learns about cancellations.
    """
    rows = [r for r in SAMPLE if since is None or datetime.fromisoformat(r["updated_at"]) >= since]
    rows.sort(key=lambda r: (datetime.fromisoformat(r["updated_at"]), r["id"]))
    return rows[offset:offset + limit], len(rows)


def to_feed_booking(row: dict) -> Booking:
    """One of your rows -> one feed booking. Leave out what you don't have."""
    return Booking(
        id=row["id"],
        number=row["id"],
        status=row["status"],
        createdAt=row["created_at"],
        modifiedAt=row["updated_at"],
        url=f"https://your-app.example.com/admin/bookings/{row['id']}",
        booking=Slot(dateTime=row["slot"], mode=row["mode"]),
        customer=Customer(name=row["customer_name"], phone=row["mobile"]),
        vehicle=Vehicle(registrationNumber=row["reg_no"], make=row["make"], model=row["model"], fuelType=row["fuel"]),
        items=[Item(name=s["title"], total=s["price"]) for s in row["services"]],
        totals=Totals(total=row["total"]),
        payment=Payment(method=row["payment"], paid=row["paid"]),
    )


# ---------------------------------------------------------------------------
# The endpoint. Usually no changes needed below.
# ---------------------------------------------------------------------------
def _sha256(value: str) -> bytes:
    return hashlib.sha256(value.encode()).digest()


def require_feed_key(authorization: str = Header(default="")) -> None:
    key = authorization[7:].strip() if authorization.startswith("Bearer ") else ""
    # Compare hashes so the comparison takes the same time whatever the key.
    if not key or not hmac.compare_digest(_sha256(key), _sha256(FEED_KEY)):
        raise HTTPException(status_code=401, detail={"error": "bad_key", "message": "Missing or wrong key."})


def parse_since(raw: Optional[str]) -> Optional[datetime]:
    """ISO 8601 (an offset is expected; none means UTC) or Unix seconds."""
    if not raw:
        return None
    try:
        when = datetime.fromtimestamp(int(raw), tz=timezone.utc) if raw.isdigit() else datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        raise HTTPException(status_code=400, detail={"error": "bad_since", "message": "since must be ISO 8601 or Unix seconds."})
    return when if when.tzinfo else when.replace(tzinfo=timezone.utc)


app = FastAPI(title="Booking feed for GarageBabu", docs_url=None, redoc_url=None, openapi_url=None)


@app.exception_handler(HTTPException)
async def plain_errors(request, exc: HTTPException):
    # {"error": ..., "message": ...} instead of FastAPI's {"detail": {...}}
    body = exc.detail if isinstance(exc.detail, dict) else {"error": "error", "message": str(exc.detail)}
    return JSONResponse(status_code=exc.status_code, content=body)


@app.get("/garagebabu/bookings", response_model=Feed, response_model_exclude_none=False, dependencies=[Depends(require_feed_key)])
def bookings(
    response: Response,
    since: Optional[str] = None,
    page: int = Query(1, ge=1),
    per_page: int = Query(50, ge=1),
) -> Feed:
    when = parse_since(since)
    per_page = min(per_page, MAX_PER_PAGE)
    rows, total = find_bookings(when, (page - 1) * per_page, per_page)
    items = [to_feed_booking(r) for r in rows]
    response.headers["Cache-Control"] = "no-store"
    return Feed(
        page=page,
        perPage=per_page,
        total=total,
        totalPages=math.ceil(total / per_page),
        nextSince=items[-1].modifiedAt if items else (when.isoformat() if when else None),
        bookings=items,
    )
