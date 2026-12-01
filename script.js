/* =========================================================
   ELIANA'S NAIL STUDIO — CLEAN BOOKING SYSTEM
   Replaces the old booking JavaScript.
   Existing Supabase appointment records are NOT deleted.
========================================================= */

(() => {
  "use strict";

  /* ---------- Supabase ---------- */
  const SUPABASE_URL = "https://kyonstvpolakjhrecqcj.supabase.co";
  const SUPABASE_ANON_KEY = "sb_publishable_nsqFsxiE1238R9D4QZqiQA_bJfMioyd";
  let db = null;

  /* ---------- Schedule ---------- */
  const WEEKLY_SCHEDULE_START = "2026-11-16";
  const OPEN_MINUTES = 9 * 60;
  const LAST_START_MINUTES = 20 * 60;
  const CLOSE_MINUTES = 20 * 60 + 30; // 8:30 PM
  const SLOT_MINUTES = 30;

  // Sunday=0, Monday=1, Tuesday=2, Wednesday=3,
  // Thursday=4, Friday=5, Saturday=6.
  const CLOSED_WEEKDAYS = [0, 1, 2, 5];
  const NINE_AM_ONLY_DAYS = [3, 4];

  // Actual service time only. Polish/design do not add time.
  const SERVICE_HOURS = {
    "Manicure": 1.5,
    "Pedicure": 2,
    "Gel": 1.5,
    "Acrylic": 2.5,
    "Basic": 0.5
  };

  /* ---------- State ---------- */
  let datePicker = null;
  let chosenDate = "";
  let chosenTime = "";
  let extraServices = [];
  let dateBlocks = [];
  let databaseClosedDays = [];
  let requestVersion = 0;
  let timeContainer = null;
  let isBooking = false;

  /* ---------- DOM helpers ---------- */
  const byId = id => document.getElementById(id);
  const valueOf = id => (byId(id)?.value || "").trim();

  function showMessage(message) {
    window.alert(message);
  }

  function setStatus(message) {
    if (timeContainer) timeContainer.textContent = message;
  }

  /* ---------- Date/time helpers ---------- */
  function toMinutes(value) {
    if (value == null || value === "") return NaN;
    const s = String(value).trim();

    let m = s.match(/^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/);
    if (m) return Number(m[1]) * 60 + Number(m[2]);

    m = s.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
    if (!m) return NaN;

    let h = Number(m[1]);
    const min = Number(m[2]);
    const ampm = m[3].toUpperCase();

    if (h < 1 || h > 12 || min > 59) return NaN;
    if (ampm === "AM" && h === 12) h = 0;
    if (ampm === "PM" && h !== 12) h += 12;

    return h * 60 + min;
  }

  function toDisplayTime(minutes) {
    const h24 = Math.floor(minutes / 60);
    const min = minutes % 60;
    const ampm = h24 >= 12 ? "PM" : "AM";
    const h12 = h24 % 12 || 12;

    return `${h12}:${String(min).padStart(2, "0")} ${ampm}`;
  }

  function localDateString(date = new Date()) {
    return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  }

  function dateFromString(s) {
    const [y, m, d] = s.split("-").map(Number);
    return new Date(y, m - 1, d);
  }

  function overlaps(aStart, aEnd, bStart, bEnd) {
    return aStart < bEnd && aEnd > bStart;
  }

  function isPast(date, time) {
    if (date < localDateString()) return true;
    if (date > localDateString()) return false;

    return toMinutes(time) <=
      new Date().getHours() * 60 +
      new Date().getMinutes();
  }

  function getServiceHours(service) {
    return Number(SERVICE_HOURS[service]) || 1;
  }

  function appointmentHours() {
    let hours = getServiceHours(valueOf("serviceSelect"));

    extraServices.forEach(item => {
      hours += getServiceHours(item.service);
    });

    return hours;
  }

  function appointmentSlotTimes(startTime, hours) {
    const start = toMinutes(startTime);
    const count = Math.ceil(hours * 60 / SLOT_MINUTES);

    return Array.from(
      { length: count },
      (_, i) => start + i * SLOT_MINUTES
    );
  }

  /* ---------- Supabase setup and data ---------- */
  function connectSupabase() {
    if (!window.supabase?.createClient) {
      console.error(
        "Supabase JS library is missing. Load @supabase/supabase-js before this file."
      );
      return null;
    }

    if (!db) {
      db = window.supabase.createClient(
        SUPABASE_URL,
        SUPABASE_ANON_KEY
      );
    }

    return db;
  }

  async function loadAvailability() {
    if (!db) throw new Error("Supabase is not connected.");

    const [blocks, closedDays] = await Promise.all([
      db.from("availability_blocks").select("*"),
      db.from("blocked_weekdays").select("*")
    ]);

    if (blocks.error) throw blocks.error;
    if (closedDays.error) throw closedDays.error;

    dateBlocks = blocks.data || [];

    databaseClosedDays = (closedDays.data || [])
      .map(row => Number(row.weekday))
      .filter(day => Number.isInteger(day) && day >= 0 && day <= 6);
  }

  function blocksForDate(date) {
    return dateBlocks.filter(block => block.blocked_date === date);
  }

  function isDateUnavailable(dateString) {
    if (!dateString) return true;

    const day = dateFromString(dateString).getDay();

    if (dateString >= WEEKLY_SCHEDULE_START) {
      if (CLOSED_WEEKDAYS.includes(day)) return true;

      // Wednesday, Thursday and Saturday use the new schedule.
      if (![3, 4, 6].includes(day) &&
          databaseClosedDays.includes(day)) {
        return true;
      }
    }

    return blocksForDate(dateString).some(
      block => block.all_day === true
    );
  }

  function dateSpecificBlockOverlaps(dateString, start, end) {
    const day = dateFromString(dateString).getDay();

    const isNineAmOnlyOverride =
      dateString >= WEEKLY_SCHEDULE_START &&
      NINE_AM_ONLY_DAYS.includes(day) &&
      start === OPEN_MINUTES;

    return blocksForDate(dateString).some(block => {
      if (block.all_day === true) return true;

      // Ignore old partial-day blocks for the Wednesday/Thursday
      // 9 AM appointment. All-day blocks are still enforced.
      if (isNineAmOnlyOverride) return false;

      const bStart = toMinutes(block.start_time);
      const bEnd = toMinutes(block.end_time);

      if (!Number.isFinite(bStart) || !Number.isFinite(bEnd)) {
        return false;
      }

      return overlaps(start, end, bStart, bEnd);
    });
  }

  async function getBookedByDate() {
    if (!db) throw new Error("Supabase is not connected.");

    const { data, error } = await db
      .from("appointments")
      .select("*");

    if (error) throw error;

    const result = {};

    (data || []).forEach(row => {
      if (!row.date) return;

      const status = String(row.status || "active").toLowerCase();

      if (["cancelled", "canceled", "deleted"].includes(status)) {
        return;
      }

      if (!result[row.date]) result[row.date] = [];

      let occupied = [];

      if (Array.isArray(row.blocked_times) &&
          row.blocked_times.length) {
        occupied = row.blocked_times
          .map(toMinutes)
          .filter(Number.isFinite);
      } else if (row.time) {
        const start = toMinutes(row.time);
        const hours = Number(row.duration) ||
          getServiceHours(row.service);

        occupied = appointmentSlotTimes(row.time, hours);

        if (!Number.isFinite(start)) occupied = [];
      }

      result[row.date].push(...occupied);
    });

    return result;
  }

  /* ---------- Schedule validation ---------- */
  function isAllowedStart(dateString, startMinutes) {
    const day = dateFromString(dateString).getDay();

    if (dateString >= WEEKLY_SCHEDULE_START) {
      if (CLOSED_WEEKDAYS.includes(day)) return false;

      if (NINE_AM_ONLY_DAYS.includes(day)) {
        return startMinutes === OPEN_MINUTES;
      }

      if (day === 6) {
        return startMinutes >= OPEN_MINUTES &&
          startMinutes <= LAST_START_MINUTES;
      }

      return false;
    }

    // Before the new schedule begins, use 9 AM–8 PM.
    return startMinutes >= OPEN_MINUTES &&
      startMinutes <= LAST_START_MINUTES &&
      !CLOSED_WEEKDAYS.includes(day);
  }

  function isStartSlotBlockedByDB(dateString, startMinutes) {
    const day = dateFromString(dateString).getDay();

    const isAllowedNine =
      dateString >= WEEKLY_SCHEDULE_START &&
      NINE_AM_ONLY_DAYS.includes(day) &&
      startMinutes === OPEN_MINUTES;

    if (isAllowedNine) return false;

    return blocksForDate(dateString).some(block => {
      if (block.all_day === true) return true;

      const bStart = toMinutes(block.start_time);
      const bEnd = toMinutes(block.end_time);

      if (!Number.isFinite(bStart) || !Number.isFinite(bEnd)) {
        return false;
      }

      return overlaps(
        startMinutes,
        startMinutes + SLOT_MINUTES,
        bStart,
        bEnd
      );
    });
  }

  function makeSlotButton(time, disabled, booked) {
    const button = document.createElement("button");

    button.type = "button";
    button.className = "time-slot";
    button.textContent = time;
    button.disabled = disabled;

    if (booked) button.classList.add("booked");

    if (chosenTime === time && !disabled) {
      button.classList.add("selected");
    }

    button.addEventListener("click", () => {
      if (button.disabled) return;

      chosenTime = time;

      timeContainer.querySelectorAll(".time-slot")
        .forEach(el => el.classList.remove("selected"));

      button.classList.add("selected");
    });

    return button;
  }

```javascript
  async function renderAvailableTimes(dateString, preserve = false) {
    const version = ++requestVersion;
    const previous = preserve ? chosenTime : "";

    if (!preserve) chosenTime = "";
    if (!timeContainer) return;

    timeContainer.replaceChildren();
    if (!dateString) return;

    if (isDateUnavailable(dateString)) {
      chosenTime = "";
      setStatus("This date is unavailable. Please choose another date.");
      return;
    }

    setStatus("Loading available times…");

    try {
      const booked = await getBookedByDate();

      if (version !== requestVersion) return;

      const bookedSet = new Set(booked[dateString] || []);
      const day = dateFromString(dateString).getDay();
      const times = [];

      if (
        dateString >= WEEKLY_SCHEDULE_START &&
        NINE_AM_ONLY_DAYS.includes(day)
      ) {
        times.push(OPEN_MINUTES);
      } else {
        for (
          let t = OPEN_MINUTES;
          t <= LAST_START_MINUTES;
          t += SLOT_MINUTES
        ) {
          times.push(t);
        }
      }

      const hours = appointmentHours();
      const durationMinutes =
        Math.ceil(hours * 60 / SLOT_MINUTES) * SLOT_MINUTES;

      let previousStillAvailable = false;

      timeContainer.replaceChildren();

      times.forEach(start => {
        const time = toDisplayTime(start);
        const end = start + durationMinutes;
        const occupied = appointmentSlotTimes(time, hours);

        const bookedConflict = occupied.some(
          minute => bookedSet.has(minute)
        );

        const blocked =
          isStartSlotBlockedByDB(dateString, start) ||
          dateSpecificBlockOverlaps(dateString, start, end);

        const late = end > CLOSE_MINUTES;
        const past = isPast(dateString, time);

        const disabled =
          bookedConflict ||
          blocked ||
          late ||
          past ||
          !isAllowedStart(dateString, start);

        if (time === previous && !disabled) {
          previousStillAvailable = true;
        }

        timeContainer.appendChild(
          makeSlotButton(
            time,
            disabled,
            bookedConflict || blocked || late || past
          )
        );
      });

      chosenTime = previousStillAvailable ? previous : "";

      if (chosenTime) {
        timeContainer.querySelectorAll(".time-slot").forEach(button => {
          if (button.textContent === chosenTime) {
            button.classList.add("selected");
          }
        });
      }

      if (!times.length) {
        setStatus("No appointment times are available on this date.");
      }
    } catch (error) {
      console.error("Could not load booking availability:", error);
      setStatus("Could not load appointment times. Please refresh or try again.");
    }
  }

  /* ---------- Calendar ---------- */
  function initializeCalendar() {
    const input = byId("appointmentDate");

    if (!input) {
      console.error('Booking calendar input #appointmentDate was not found.');
      return;
    }

    if (window.flatpickr) {
      if (datePicker) datePicker.destroy();

      datePicker = window.flatpickr(input, {
        dateFormat: "Y-m-d",
        minDate: "today",

        disable: [
          date => isDateUnavailable(localDateString(date))
        ],

        onChange: (dates, dateString) => {
          chosenDate = dateString;
          chosenTime = "";
          renderAvailableTimes(dateString);
        }
      });
    } else {
      input.type = "date";
      input.min = localDateString();

      input.addEventListener("change", () => {
        chosenDate = input.value;
        chosenTime = "";
        renderAvailableTimes(chosenDate);
      });
    }
  }

  /* ---------- Additional services ---------- */
  function renderExtraServices() {
    const container = byId("selectedAdditionalServices");
    if (!container) return;

    container.replaceChildren();

    extraServices.forEach((item, index) => {
      const row = document.createElement("div");
      row.className = "selected-additional-service";

      const label = document.createElement("span");

      label.textContent = [
        item.service,
        item.polish,
        item.design,
        item.designDetails
      ].filter(Boolean).join(" • ");

      const remove = document.createElement("button");
      remove.type = "button";
      remove.textContent = "×";

      remove.setAttribute(
        "aria-label",
        `Remove ${item.service}`
      );

      remove.addEventListener("click", () => {
        extraServices.splice(index, 1);
        renderExtraServices();

        if (chosenDate) {
          renderAvailableTimes(chosenDate, true);
        }
      });

      row.append(label, remove);
      container.appendChild(row);
    });
  }

  window.openAdditionalServicePopup = function () {
    const popup = byId("additionalServicePopup");

    if (popup) {
      popup.style.display = "flex";
    }
  };

  window.closeAdditionalServicePopup = function () {
    const popup = byId("additionalServicePopup");

    if (popup) {
      popup.style.display = "none";
    }
  };

  window.saveAdditionalServiceOptions = function () {
    const service = valueOf("additionalServiceType");

    if (!service) {
      return showMessage("Please select an additional service.");
    }

    extraServices.push({
      service,
      polish: valueOf("additionalPolishSelect"),
      design: valueOf("additionalDesignSelect"),
      designDetails: valueOf("additionalDesignDetails")
    });

    [
      "additionalServiceType",
      "additionalPolishSelect",
      "additionalDesignSelect",
      "additionalDesignDetails"
    ].forEach(id => {
      if (byId(id)) byId(id).value = "";
    });

    renderExtraServices();
    window.closeAdditionalServicePopup();

    if (chosenDate) {
      renderAvailableTimes(chosenDate, true);
    }
  };

  /* ---------- Confirm/cancel popup ---------- */
  window.closePopup = function () {
    const popup = byId("bookingPopup");

    if (popup) {
      popup.style.display = "none";
    }
  };

  /* ---------- Booking submission ---------- */
  window.bookAppointment = async function () {
    if (isBooking) return;

    if (!db) {
      return showMessage(
        "Booking system is not connected. Please refresh the page."
      );
    }

    const name = valueOf("clientName");
    const phone = valueOf("clientPhone");
    const service = valueOf("serviceSelect");
    const polish = valueOf("polishSelect");
    const design = valueOf("designSelect");

    if (!name) return showMessage("Please enter your name.");
    if (!phone) return showMessage("Please enter your phone number.");
    if (!service) return showMessage("Please select a service.");
    if (!design) return showMessage("Please select a design.");

    if (!chosenDate || !chosenTime) {
      return showMessage("Please choose an appointment date and time.");
    }

    if (isPast(chosenDate, chosenTime)) {
      return showMessage("That appointment time has already passed.");
    }

    isBooking = true;

    try {
      const { data: userData, error: authError } =
        await db.auth.getUser();

      const user = userData?.user;

      if (authError || !user) {
        showMessage("Please log in or create an account before booking.");
        window.location.href = "login.html";
        return;
      }

      await loadAvailability();

      if (isDateUnavailable(chosenDate)) {
        return showMessage(
          "This date is unavailable. Please select another date."
        );
      }

      const start = toMinutes(chosenTime);
      const hours = appointmentHours();

      const durationMinutes =
        Math.ceil(hours * 60 / SLOT_MINUTES) * SLOT_MINUTES;

      const end = start + durationMinutes;

      if (!isAllowedStart(chosenDate, start)) {
        return showMessage(
          "That start time is not available on this day."
        );
      }

      if (end > CLOSE_MINUTES) {
        return showMessage(
          "This appointment would end after closing. Please choose an earlier time."
        );
      }

      if (
        isStartSlotBlockedByDB(chosenDate, start) ||
        dateSpecificBlockOverlaps(chosenDate, start, end)
      ) {
        await renderAvailableTimes(chosenDate);

        return showMessage(
          "That time overlaps a blocked period. Please choose another time."
        );
      }

      const booked = await getBookedByDate();
      const occupied = appointmentSlotTimes(chosenTime, hours);
      const alreadyBooked = new Set(booked[chosenDate] || []);

      if (occupied.some(minute => alreadyBooked.has(minute))) {
        await renderAvailableTimes(chosenDate);

        return showMessage(
          "That appointment time was just booked. Please choose another time."
        );
      }

      const blockedTimes = occupied.map(toDisplayTime);

      const appointment = {
        user_id: user.id,
        name,
        phone,
        date: chosenDate,
        time: chosenTime,
        duration: durationMinutes / 60,
        blocked_times: blockedTimes,
        service,
        polish,
        design,
        additional_services: extraServices,
        notes: "",
        status: "active",
        created_at: new Date().toISOString()
      };

      const { error } = await db
        .from("appointments")
        .insert([appointment]);

      if (error) throw error;

      const confirmation = byId("bookingPopup");

      if (confirmation) {
        confirmation.style.display = "flex";
      } else {
        showMessage("Your appointment has been booked!");
      }

      [
        "clientName",
        "clientPhone",
        "serviceSelect",
        "polishSelect",
        "designSelect",
        "appointmentDate"
      ].forEach(id => {
        if (byId(id)) byId(id).value = "";
      });

      chosenDate = "";
      chosenTime = "";
      extraServices = [];

      renderExtraServices();

      if (datePicker) datePicker.clear();
      if (timeContainer) timeContainer.replaceChildren();

    } catch (error) {
      console.error("Appointment booking failed:", error);

      showMessage(
        error?.message ||
        "Your appointment could not be saved. Please try again."
      );
    } finally {
      isBooking = false;
    }
  };

```javascript
  /* ---------- Keep time selection stable on form changes ---------- */
  function bindBookingFields() {
    [
      "serviceSelect",
      "polishSelect",
      "designSelect"
    ].forEach(id => {
      const element = byId(id);

      if (!element ||
          element.dataset.cleanBookingBound === "true") {
        return;
      }

      element.dataset.cleanBookingBound = "true";

      element.addEventListener("change", () => {
        // Design and polish do not affect duration.
        // Preserve the selected time when still available.
        if (chosenDate) {
          renderAvailableTimes(chosenDate, true);
        }
      });
    });
  }

  /* ---------- Optional mobile navigation ---------- */
  function bindMobileNavigation() {
    const nav = document.querySelector("nav");
    const menuButton = document.querySelector(".mobile-menu-btn");
    const scrollArrow = byId("scrollArrow");

    if (
      menuButton &&
      nav &&
      menuButton.dataset.cleanNavBound !== "true"
    ) {
      menuButton.dataset.cleanNavBound = "true";

      menuButton.addEventListener("click", () => {
        const open = nav.classList.toggle("mobile-open");

        document.body.classList.toggle("menu-open", open);

        menuButton.textContent = open ? "✕" : "☰";

        menuButton.setAttribute(
          "aria-expanded",
          String(open)
        );
      });
    }

    document.querySelectorAll("nav a").forEach(link => {
      if (link.dataset.cleanNavBound === "true") return;

      link.dataset.cleanNavBound = "true";

      link.addEventListener("click", () => {
        nav?.classList.remove("mobile-open");
        document.body.classList.remove("menu-open");

        if (menuButton) {
          menuButton.textContent = "☰";

          menuButton.setAttribute(
            "aria-expanded",
            "false"
          );
        }
      });
    });

    if (
      scrollArrow &&
      scrollArrow.dataset.cleanNavBound !== "true"
    ) {
      scrollArrow.dataset.cleanNavBound = "true";

      scrollArrow.addEventListener("click", () => {
        document.body.style.overflow = "auto";
        document.body.classList.remove("lock-scroll");
      });
    }
  }

  /* ---------- Start booking system ---------- */
  async function startBookingSystem() {
    timeContainer = byId("timeSlots");

    // Initialize the calendar before contacting Supabase.
    // This prevents a database error from hiding the calendar.
    initializeCalendar();

    bindBookingFields();
    bindMobileNavigation();
    renderExtraServices();

    connectSupabase();

    if (!db) {
      setStatus(
        "Booking connection is unavailable. Please refresh the page."
      );
      return;
    }

    try {
      await loadAvailability();

      if (datePicker) {
        datePicker.redraw();
      }

      if (chosenDate) {
        await renderAvailableTimes(chosenDate, true);
      }

      console.info("Clean booking system initialized.");

    } catch (error) {
      console.error(
        "Availability settings could not be loaded:",
        error
      );

      setStatus(
        "Availability could not be loaded. Please refresh the page."
      );

      // Keep the calendar initialized even if availability fails.
    }
  }

  /* ---------- Initialize when page is ready ---------- */
  if (document.readyState === "loading") {
    document.addEventListener(
      "DOMContentLoaded",
      startBookingSystem,
      { once: true }
    );
  } else {
    startBookingSystem();
  }

})();
