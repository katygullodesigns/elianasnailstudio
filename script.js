
/* =========================================================
   ELIANA'S NAIL STUDIO
   Complete Booking System

   Matches the supplied index.html.

   Existing Supabase appointment records are preserved.
   Polish and design do not add appointment duration.
========================================================= */

(() => {
  "use strict";

  /* =========================================================
     1. SUPABASE
  ========================================================= */

  const SUPABASE_URL =
    "https://kyonstvpolakjhrecqcj.supabase.co";

  const SUPABASE_ANON_KEY =
    "sb_publishable_nsqFsxiE1238R9D4QZqiQA_bJfMioyd";

  let db = null;


  /* =========================================================
     2. SCHEDULE SETTINGS
  ========================================================= */

  const WEEKLY_SCHEDULE_START = "2026-11-16";

  const OPEN_MINUTES = 9 * 60;       // 9:00 AM
  const LAST_START_MINUTES = 20 * 60; // 8:00 PM
  const CLOSE_MINUTES = 20 * 60 + 30; // 8:30 PM

  const SLOT_MINUTES = 30;

  // Sunday = 0, Monday = 1, Tuesday = 2,
  // Wednesday = 3, Thursday = 4,
  // Friday = 5, Saturday = 6.

  const CLOSED_WEEKDAYS = [0, 1, 2, 5];

  const NINE_AM_ONLY_DAYS = [3, 4];

  const OPEN_DAYS = [3, 4, 6];


  /* =========================================================
     3. SERVICE DURATIONS

     Polish and design do NOT add time.

     Main service:
       Manicure = 1.5 hours
       Pedicure = 2 hours

     Additional services add the duration of the actual
     additional service selected.
  ========================================================= */

  const SERVICE_HOURS = {
    "Manicure": 1.5,
    "Pedicure": 2
  };


  /* =========================================================
     4. STATE
  ========================================================= */

  let datePicker = null;

  let chosenDate = "";
  let chosenTime = "";

  let extraServices = [];

  let dateBlocks = [];
  let databaseClosedDays = [];

  let requestVersion = 0;

  let timeContainer = null;

  let isBooking = false;


  /* =========================================================
     5. DOM HELPERS
  ========================================================= */

  const byId = id => document.getElementById(id);

  const valueOf = id =>
    (byId(id)?.value || "").trim();


  function showMessage(message) {
    window.alert(message);
  }


  function setStatus(message) {
    if (!timeContainer) return;

    let status = timeContainer.querySelector(
      ".availability-message"
    );

    if (!status) {
      status = document.createElement("p");
      status.className = "availability-message";
      status.setAttribute("role", "status");

      timeContainer.prepend(status);
    }

    status.textContent = message;
  }


  function clearTimeSlots() {
    if (!timeContainer) return;

    timeContainer.querySelectorAll(".time-slot")
      .forEach(button => button.remove());
  }


  /* =========================================================
     6. DATE AND TIME HELPERS
  ========================================================= */

  function toMinutes(value) {
    if (value == null || value === "") {
      return NaN;
    }

    const s = String(value).trim();

    // 24-hour time: 09:30 or 09:30:00
    let match = s.match(
      /^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/
    );

    if (match) {
      const hours = Number(match[1]);
      const minutes = Number(match[2]);

      if (
        hours < 0 ||
        hours > 23 ||
        minutes < 0 ||
        minutes > 59
      ) {
        return NaN;
      }

      return hours * 60 + minutes;
    }

    // 12-hour time: 9:30 AM
    match = s.match(
      /^(\d{1,2}):(\d{2})\s*(AM|PM)$/i
    );

    if (!match) return NaN;

    let hours = Number(match[1]);

    const minutes = Number(match[2]);

    const ampm = match[3].toUpperCase();

    if (
      hours < 1 ||
      hours > 12 ||
      minutes < 0 ||
      minutes > 59
    ) {
      return NaN;
    }

    if (ampm === "AM" && hours === 12) {
      hours = 0;
    }

    if (ampm === "PM" && hours !== 12) {
      hours += 12;
    }

    return hours * 60 + minutes;
  }


  function toDisplayTime(minutes) {
    const hours24 = Math.floor(minutes / 60);

    const minutesPart = minutes % 60;

    const ampm = hours24 >= 12 ? "PM" : "AM";

    const hours12 = hours24 % 12 || 12;

    return (
      `${hours12}:` +
      `${String(minutesPart).padStart(2, "0")} ` +
      ampm
    );
  }


  function localDateString(date = new Date()) {
    return (
      `${date.getFullYear()}-` +
      `${String(date.getMonth() + 1).padStart(2, "0")}-` +
      `${String(date.getDate()).padStart(2, "0")}`
    );
  }


  function dateFromString(dateString) {
    const [year, month, day] =
      dateString.split("-").map(Number);

    return new Date(year, month - 1, day);
  }


  function overlaps(aStart, aEnd, bStart, bEnd) {
    return aStart < bEnd && aEnd > bStart;
  }


  function isPast(dateString, timeString) {
    const today = localDateString();

    if (dateString < today) return true;

    if (dateString > today) return false;

    const now = new Date();

    const currentMinutes =
      now.getHours() * 60 + now.getMinutes();

    return toMinutes(timeString) <= currentMinutes;
  }


  /* =========================================================
     7. APPOINTMENT DURATION

     Design and polish are intentionally ignored.

     Example:
       Manicure + Gel + Max Design = 1.5 hours
       Pedicure + Acrylic + Basic = 2 hours

     Additional Manicure = +1.5 hours
     Additional Pedicure = +2 hours
  ========================================================= */

  function getServiceHours(service) {
    return Number(SERVICE_HOURS[service]) || 0;
  }


  function appointmentHours() {
    let totalHours = getServiceHours(
      valueOf("serviceSelect")
    );

    extraServices.forEach(item => {
      totalHours += getServiceHours(item.service);
    });

    return totalHours;
  }


  function appointmentSlotTimes(startTime, hours) {
    const start = toMinutes(startTime);

    if (!Number.isFinite(start)) {
      return [];
    }

    const durationMinutes =
      Math.ceil(hours * 60 / SLOT_MINUTES) *
      SLOT_MINUTES;

    const count = durationMinutes / SLOT_MINUTES;

    return Array.from(
      { length: count },
      (_, index) => start + index * SLOT_MINUTES
    );
  }


  /* =========================================================
     8. CONNECT SUPABASE
  ========================================================= */

  function connectSupabase() {
    if (!window.supabase?.createClient) {
      console.error(
        "Supabase library is missing. " +
        "Check the Supabase script in index.html."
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


  /* =========================================================
     9. LOAD AVAILABILITY SETTINGS
  ========================================================= */

  async function loadAvailability() {
    if (!db) {
      throw new Error("Supabase is not connected.");
    }

    const [blocksResult, weekdaysResult] =
      await Promise.all([
        db.from("availability_blocks").select("*"),

        db.from("blocked_weekdays").select("*")
      ]);

    if (blocksResult.error) {
      throw blocksResult.error;
    }

    if (weekdaysResult.error) {
      throw weekdaysResult.error;
    }

    dateBlocks = blocksResult.data || [];

    databaseClosedDays =
      (weekdaysResult.data || [])
        .map(row => Number(row.weekday))
        .filter(
          day =>
            Number.isInteger(day) &&
            day >= 0 &&
            day <= 6
        );
  }


  /* =========================================================
     10. DATABASE DATE BLOCKS
  ========================================================= */

  function blocksForDate(dateString) {
    return dateBlocks.filter(
      block => block.blocked_date === dateString
    );
  }


  function isDateUnavailable(dateString) {
    if (!dateString) return true;

    const day = dateFromString(dateString).getDay();

    if (dateString >= WEEKLY_SCHEDULE_START) {
      if (CLOSED_WEEKDAYS.includes(day)) {
        return true;
      }

      // After the new schedule starts, only Wednesday,
      // Thursday, and Saturday are regular booking days.
      if (!OPEN_DAYS.includes(day)) {
        return true;
      }

      // Apply database weekday blocks to other open days.
      if (
        !NINE_AM_ONLY_DAYS.includes(day) &&
        databaseClosedDays.includes(day)
      ) {
        return true;
      }
    }

    return blocksForDate(dateString).some(
      block => block.all_day === true
    );
  }


  function dateSpecificBlockOverlaps(
    dateString,
    start,
    end
  ) {
    return blocksForDate(dateString).some(block => {
      if (block.all_day === true) {
        return true;
      }

      const blockStart =
        toMinutes(block.start_time);

      const blockEnd =
        toMinutes(block.end_time);

      if (
        !Number.isFinite(blockStart) ||
        !Number.isFinite(blockEnd)
      ) {
        return false;
      }

      return overlaps(
        start,
        end,
        blockStart,
        blockEnd
      );
    });
  }


  /* =========================================================
     11. LOAD EXISTING APPOINTMENTS

     Existing appointments are read, not deleted.

     blocked_times is used when available.
     Otherwise, the saved time and duration are used.
  ========================================================= */

  async function getBookedByDate() {
    if (!db) {
      throw new Error("Supabase is not connected.");
    }

    const { data, error } = await db
      .from("appointments")
      .select("*");

    if (error) throw error;

    const result = {};

    (data || []).forEach(row => {
      if (!row.date) return;

      const status =
        String(row.status || "active").toLowerCase();

      if (
        [
          "cancelled",
          "canceled",
          "deleted"
        ].includes(status)
      ) {
        return;
      }

      if (!result[row.date]) {
        result[row.date] = [];
      }

      let occupied = [];

      if (
        Array.isArray(row.blocked_times) &&
        row.blocked_times.length
      ) {
        occupied = row.blocked_times
          .map(toMinutes)
          .filter(Number.isFinite);
      } else if (row.time) {
        const duration =
          Number(row.duration) ||
          getServiceHours(row.service) ||
          1;

        occupied = appointmentSlotTimes(
          row.time,
          duration
        );
      }

      result[row.date].push(...occupied);
    });

    return result;
  }


  /* =========================================================
     12. VALIDATE START TIMES
  ========================================================= */

  function isAllowedStart(dateString, startMinutes) {
    const day = dateFromString(dateString).getDay();

    if (dateString >= WEEKLY_SCHEDULE_START) {
      if (CLOSED_WEEKDAYS.includes(day)) {
        return false;
      }

      // Wednesday and Thursday: 9 AM only.
      if (NINE_AM_ONLY_DAYS.includes(day)) {
        return startMinutes === OPEN_MINUTES;
      }

      // Saturday: 9 AM through 8 PM start times.
      if (day === 6) {
        return (
          startMinutes >= OPEN_MINUTES &&
          startMinutes <= LAST_START_MINUTES
        );
      }

      return false;
    }

    // Previous schedule before November 16, 2026.
    return (
      startMinutes >= OPEN_MINUTES &&
      startMinutes <= LAST_START_MINUTES &&
      !CLOSED_WEEKDAYS.includes(day)
    );
  }


  function isStartSlotBlockedByDB(
    dateString,
    startMinutes
  ) {
    const endMinutes =
      startMinutes + SLOT_MINUTES;

    return dateSpecificBlockOverlaps(
      dateString,
      startMinutes,
      endMinutes
    );
  }


  /* =========================================================
     13. TIME SLOT BUTTONS
  ========================================================= */

  function makeSlotButton(
    time,
    disabled,
    booked
  ) {
    const button = document.createElement("button");

    button.type = "button";

    button.className = "time-slot";

    button.textContent = time;

    button.disabled = disabled;

    if (booked) {
      button.classList.add("booked");
    }

    if (
      chosenTime === time &&
      !disabled
    ) {
      button.classList.add("selected");
    }

    button.addEventListener("click", () => {
      if (button.disabled) return;

      chosenTime = time;

      timeContainer
        .querySelectorAll(".time-slot")
        .forEach(element => {
          element.classList.remove("selected");
        });

      button.classList.add("selected");
    });

    return button;
  }


  /* =========================================================
     14. RENDER AVAILABLE TIMES
  ========================================================= */

  async function renderAvailableTimes(
    dateString,
    preserve = false
  ) {
    const version = ++requestVersion;

    const previousTime =
      preserve ? chosenTime : "";

    if (!preserve) {
      chosenTime = "";
    }

    if (!timeContainer) return;

    clearTimeSlots();

    if (!dateString) {
      setStatus(
        "Select an available date to see appointment times."
      );

      return;
    }

    if (isDateUnavailable(dateString)) {
      chosenTime = "";

      setStatus(
        "This date is unavailable. Please choose another date."
      );

      return;
    }

    setStatus("Loading available times...");

    try {
      const booked = await getBookedByDate();

      if (version !== requestVersion) {
        return;
      }

      const bookedSet = new Set(
        booked[dateString] || []
      );

      const day =
        dateFromString(dateString).getDay();

      const times = [];

      if (
        dateString >= WEEKLY_SCHEDULE_START &&
        NINE_AM_ONLY_DAYS.includes(day)
      ) {
        times.push(OPEN_MINUTES);
      } else {
        for (
          let start = OPEN_MINUTES;
          start <= LAST_START_MINUTES;
          start += SLOT_MINUTES
        ) {
          times.push(start);
        }
      }

      const hours = appointmentHours();

      if (hours <= 0) {
        setStatus(
          "Please select a service before choosing a time."
        );

        return;
      }

      const durationMinutes =
        Math.ceil(hours * 60 / SLOT_MINUTES) *
        SLOT_MINUTES;

      let previousStillAvailable = false;

      times.forEach(start => {
        const time = toDisplayTime(start);

        const end = start + durationMinutes;

        const occupied = appointmentSlotTimes(
          time,
          hours
        );

        const bookedConflict = occupied.some(
          minute => bookedSet.has(minute)
        );

        const blocked =
          isStartSlotBlockedByDB(
            dateString,
            start
          ) ||
          dateSpecificBlockOverlaps(
            dateString,
            start,
            end
          );

        const tooLate = end > CLOSE_MINUTES;

        const past = isPast(dateString, time);

        const allowed =
          isAllowedStart(dateString, start);

        const disabled =
          bookedConflict ||
          blocked ||
          tooLate ||
          past ||
          !allowed;

        if (
          time === previousTime &&
          !disabled
        ) {
          previousStillAvailable = true;
        }

        timeContainer.appendChild(
          makeSlotButton(
            time,
            disabled,
            bookedConflict ||
            blocked ||
            tooLate ||
            past
          )
        );
      });

      chosenTime =
        previousStillAvailable
          ? previousTime
          : "";

      if (chosenTime) {
        timeContainer
          .querySelectorAll(".time-slot")
          .forEach(button => {
            if (button.textContent === chosenTime) {
              button.classList.add("selected");
            }
          });
      }

      const availableButtons =
        timeContainer.querySelectorAll(
          ".time-slot:not(:disabled)"
        );

      if (availableButtons.length === 0) {
        setStatus(
          "No appointment times are available on this date."
        );
      } else {
        setStatus(
          "Select an available appointment time."
        );
      }

    } catch (error) {
      console.error(
        "Could not load available times:",
        error
      );

      setStatus(
        "Could not load appointment times. Please try again."
      );
    }
  }


  /* =========================================================
     15. FLATPICKR CALENDAR
  ========================================================= */

  
function initializeCalendar() {
  const input = byId("appointmentDate");

  if (!input) {
    console.error("Calendar input was not found.");
    return;
  }

  if (typeof window.flatpickr !== "function") {
    console.error("Flatpickr is not loaded.");
    return;
  }

  // Prevent multiple calendar instances.
  if (input._flatpickr) {
    input._flatpickr.destroy();
  }

  datePicker = window.flatpickr(input, {
    dateFormat: "Y-m-d",
    minDate: "today",
    disableMobile: true,

    // Display the calendar directly beneath the input.
    inline: true,

    // Do not append to calendarContainer.
    // That element does not exist in your HTML.

    disable: [
      function(date) {
        const dateString = localDateString(date);

        return isDateUnavailable(dateString);
      }
    ],

    onReady: function(selectedDates, dateString, instance) {
      instance.calendarContainer.classList.add(
        "eliana-calendar"
      );
    },

    onChange: function(selectedDates, dateString) {
      chosenDate = dateString;
      chosenTime = "";

      renderAvailableTimes(dateString);
    }
  });
}


  /* =========================================================
     16. AVAILABLE DATES POPUP
  ========================================================= */

  window.openAvailabilityPopup = async function () {
    const popup = byId("availabilityPopup");

    if (!popup) {
      console.error(
        "Availability popup was not found."
      );

      return;
    }

    if (!valueOf("serviceSelect")) {
      showMessage("Please select a service first.");
      return;
    }

    if (!valueOf("polishSelect")) {
      showMessage("Please select a polish type.");
      return;
    }

    if (!valueOf("designSelect")) {
      showMessage("Please select a design.");
      return;
    }

    popup.classList.add("is-open");

    document.body.classList.add("lock-scroll");

      if (chosenDate) {
        datePicker.setDate(
          chosenDate,
          false
        );
      }
    }

    if (chosenDate) button.addEventListener("click", async function () {
      await renderAvailableTimes(
        chosenDate,
        true
      );
    } else {
      setStatus(
        "Select an available date to see appointment times."
      );
    }
  };


  window.closeAvailabilityPopup = function () {
    const popup = byId("availabilityPopup");

    if (popup) {
      popup.classList.remove("is-open");
    }

    document.body.classList.remove("lock-scroll");
  };


  /* =========================================================
     17. CONFIRM DATE AND TIME
  ========================================================= */

  window.confirmSelectedDateTime = function () {
    if (!chosenDate) {
      showMessage(
        "Please select an appointment date."
      );

      return;
    }

    if (!chosenTime) {
      showMessage(
        "Please select an available appointment time."
      );

      return;
    }

    const summary =
      byId("selectedAppointmentSummary");

    if (summary) {
      summary.textContent =
        `Selected appointment: ${chosenDate} at ${chosenTime}`;
    }

    window.closeAvailabilityPopup();
  };


  /* =========================================================
     18. ADDITIONAL SERVICES
  ========================================================= */

  function renderExtraServices() {
    const container =
      byId("selectedAdditionalServices");

    if (!container) return;

    container.replaceChildren();

    extraServices.forEach((item, index) => {
      const row = document.createElement("div");

      row.className =
        "selected-additional-service";

      const label =
        document.createElement("span");

      label.textContent = [
        item.service,
        item.polish,
        item.design
      ].filter(Boolean).join(" • ");

      const remove =
        document.createElement("button");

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
          renderAvailableTimes(
            chosenDate,
            true
          );
        }
      });

      row.append(label, remove);

      container.appendChild(row);
    });
  }


  window.openAdditionalServicePopup = function () {
    const popup =
      byId("additionalServicePopup");

    if (popup) {
      popup.style.display = "flex";
    }
  };


  window.closeAdditionalServicePopup = function () {
    const popup =
      byId("additionalServicePopup");

    if (popup) {
      popup.style.display = "none";
    }
  };


  window.saveAdditionalServiceOptions = function () {
    const service =
      valueOf("additionalServiceType");

    if (!service) {
      showMessage(
        "Please select an additional service."
      );

      return;
    }

    extraServices.push({
      service,

      polish:
        valueOf("additionalPolishSelect"),

      design:
        valueOf("additionalDesignSelect")
    });

    [
      "additionalServiceType",
      "additionalPolishSelect",
      "additionalDesignSelect"
    ].forEach(id => {
      if (byId(id)) {
        byId(id).value = "";
      }
    });

    renderExtraServices();

    window.closeAdditionalServicePopup();

    if (chosenDate) {
      renderAvailableTimes(
        chosenDate,
        true
      );
    }
  };


  /* =========================================================
     19. BOOKING SUCCESS POPUP
  ========================================================= */

  window.closePopup = function () {
    const popup = byId("bookingPopup");

    if (popup) {
      popup.style.display = "none";
    }
  };


  /* =========================================================
     20. BOOK APPOINTMENT
  ========================================================= */

  window.bookAppointment = async function () {
    if (isBooking) return;

    if (!db) {
      showMessage(
        "Booking system is not connected. Please refresh the page."
      );

      return;
    }

    const name = valueOf("clientName");

    const phone = valueOf("clientPhone");

    const service = valueOf("serviceSelect");

    const polish = valueOf("polishSelect");

    const design = valueOf("designSelect");


    if (!name) {
      showMessage("Please enter your name.");
      return;
    }

    if (!phone) {
      showMessage("Please enter your phone number.");
      return;
    }

    if (!service) {
      showMessage("Please select a service.");
      return;
    }

    if (!polish) {
      showMessage("Please select a polish type.");
      return;
    }

    if (!design) {
      showMessage("Please select a design.");
      return;
    }

    if (!chosenDate || !chosenTime) {
      showMessage(
        "Please choose an appointment date and time."
      );

      return;
    }

    if (isPast(chosenDate, chosenTime)) {
      showMessage(
        "That appointment time has already passed."
      );

      return;
    }

    isBooking = true;

    try {
      const { data: userData, error: authError } =
        await db.auth.getUser();

      const user = userData?.user;

      if (authError || !user) {
        showMessage(
          "Please log in or create an account before booking."
        );

        window.location.href = "login.html";

        return;
      }

      // Refresh availability immediately before booking.
      await loadAvailability();

      if (isDateUnavailable(chosenDate)) {
        showMessage(
          "This date is unavailable. Please choose another date."
        );

        return;
      }

      const start =
        toMinutes(chosenTime);

      const hours =
        appointmentHours();

      const durationMinutes =
        Math.ceil(hours * 60 / SLOT_MINUTES) *
        SLOT_MINUTES;

      const end =
        start + durationMinutes;


      if (!isAllowedStart(chosenDate, start)) {
        showMessage(
          "That start time is not available on this day."
        );

        return;
      }


      if (end > CLOSE_MINUTES) {
        showMessage(
          "This appointment would end after closing. Please choose an earlier time."
        );

        return;
      }


      if (
        isStartSlotBlockedByDB(
          chosenDate,
          start
        ) ||
        dateSpecificBlockOverlaps(
          chosenDate,
          start,
          end
        )
      ) {
        await renderAvailableTimes(
          chosenDate
        );

        showMessage(
          "That time overlaps a blocked period. Please choose another time."
        );

        return;
      }


      const booked =
        await getBookedByDate();

      const occupied =
        appointmentSlotTimes(
          chosenTime,
          hours
        );

      const alreadyBooked =
        new Set(booked[chosenDate] || []);


      if (
        occupied.some(
          minute => alreadyBooked.has(minute)
        )
      ) {
        await renderAvailableTimes(
          chosenDate
        );

        showMessage(
          "That appointment time was just booked. Please choose another time."
        );

        return;
      }


      const blockedTimes =
        occupied.map(toDisplayTime);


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

      if (error) {
        throw error;
      }


      const confirmation =
        byId("bookingPopup");

      if (confirmation) {
        confirmation.style.display = "flex";
      } else {
        showMessage(
          "Your appointment has been booked!"
        );
      }


      [
        "clientName",
        "clientPhone",
        "serviceSelect",
        "polishSelect",
        "designSelect",
        "appointmentDate"
      ].forEach(id => {
        if (byId(id)) {
          byId(id).value = "";
        }
      });


      chosenDate = "";

      chosenTime = "";

      extraServices = [];

      renderExtraServices();

      if (datePicker) {
        datePicker.clear();
      }

      if (timeContainer) {
        timeContainer.replaceChildren();
      }

      const summary =
        byId("selectedAppointmentSummary");

      if (summary) {
        summary.textContent =
          "No date or time selected.";
      }

      window.closeAvailabilityPopup();

    } catch (error) {
      console.error(
        "Appointment booking failed:",
        error
      );

      showMessage(
        error?.message ||
        "Your appointment could not be saved. Please try again."
      );

    } finally {
      isBooking = false;
    }
  };


  /* =========================================================
     21. PRESERVE DATE AND TIME WHEN FORM CHANGES
  ========================================================= */

  function bindBookingFields() {
    [
      "serviceSelect",
      "polishSelect",
      "designSelect"
    ].forEach(id => {
      const element = byId(id);

      if (!element) return;

      if (
        element.dataset.cleanBookingBound === "true"
      ) {
        return;
      }

      element.dataset.cleanBookingBound = "true";

      element.addEventListener("change", () => {
        if (chosenDate) {
          renderAvailableTimes(
            chosenDate,
            true
          );
        }
      });
    });
  }


  /* =========================================================
     22. MOBILE NAVIGATION
  ========================================================= */

  window.toggleMenu = function () {
    const nav =
      document.querySelector("nav");

    const menuButton =
      document.querySelector(".mobile-menu-btn");

    if (!nav) return;

    const open =
      nav.classList.toggle("mobile-open");

    document.body.classList.toggle(
      "menu-open",
      open
    );

    if (menuButton) {
      menuButton.textContent =
        open ? "✕" : "☰";

      menuButton.setAttribute(
        "aria-expanded",
        String(open)
      );
    }
  };


  function bindMobileNavigation() {
    const nav =
      document.querySelector("nav");

    const menuButton =
      document.querySelector(".mobile-menu-btn");

    const scrollArrow =
      byId("scrollArrow");


    if (menuButton) {
      menuButton.setAttribute(
        "aria-expanded",
        "false"
      );
    }


    document.querySelectorAll("nav a")
      .forEach(link => {
        if (
          link.dataset.cleanNavBound === "true"
        ) {
          return;
        }

        link.dataset.cleanNavBound = "true";

        link.addEventListener("click", () => {
          nav?.classList.remove("mobile-open");

          document.body.classList.remove(
            "menu-open"
          );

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
        document.body.classList.remove(
          "lock-scroll"
        );
      });
    }
  }


  /* =========================================================
     23. INITIALIZE BOOKING SYSTEM
  ========================================================= */

  async function startBookingSystem() {
    timeContainer =
      byId("timeSlots");

    // Initialize calendar first.
    // A database error must not prevent the calendar
    // from being created.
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

      // Refresh calendar disabled dates after loading
      // database blocks and blocked weekdays.
      if (datePicker) {
        datePicker.redraw();
      }

      setStatus(
        "Select an available date to see appointment times."
      );

      console.info(
        "Eliana's Nail Studio booking system initialized."
      );

    } catch (error) {
      console.error(
        "Availability settings could not be loaded:",
        error
      );

      setStatus(
        "Availability could not be loaded. Please refresh the page."
      );

      // Calendar remains initialized.
    }
  }


  /* =========================================================
     24. PAGE READY
  ========================================================= */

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


/* =========================================================
   INITIALIZE FLATPICKR CALENDAR
========================================================= */

document.addEventListener("DOMContentLoaded", function () {

    const dateInput = document.getElementById("appointmentDate");

    if (!dateInput) {
        console.error("appointmentDate input is missing.");
        return;
    }

    if (typeof flatpickr !== "function") {
        console.error("Flatpickr library did not load.");
        return;
    }

    // Destroy an existing calendar if one already exists.
    if (dateInput._flatpickr) {
        dateInput._flatpickr.destroy();
    }

    datePicker = flatpickr(dateInput, {
        dateFormat: "Y-m-d",
        minDate: "today",
        disableMobile: true,

        // Calendar opens when the date field is clicked.
        inline: false,

        onChange: function (selectedDates, dateString) {

            selectedDate = dateString;
            selectedTime = "";

            console.log("Selected date:", selectedDate);

            // Update appointment times if the time-rendering
            // function exists in the rest of your booking code.
            if (typeof renderAvailableTimes === "function") {
                renderAvailableTimes(dateString);
            }
        }
    });

    console.log("Calendar initialized successfully.");
});

