/* =========================================================
   ELIANA'S NAIL STUDIO
   COMPLETE BOOKING SYSTEM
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
     2. SCHEDULE
  ========================================================= */

  const SCHEDULE_START = "2026-11-16";

  const OPEN_TIME = 9 * 60;
  const LAST_START_TIME = 20 * 60;
  const CLOSE_TIME = 20 * 60 + 30;

  const SLOT_LENGTH = 30;

  const CLOSED_DAYS = [0, 1, 2, 5];

  const NINE_AM_ONLY_DAYS = [3, 4];

  const OPEN_DAYS = [3, 4, 6];


  /* =========================================================
     3. SERVICE DURATIONS

     Polish and design do not add appointment time.
  ========================================================= */

  const SERVICE_DURATIONS = {
    Manicure: 1.5,
    Pedicure: 2,
    Gel: 1.5,
    Acrylic: 2.5
  };


  /* =========================================================
     4. STATE
  ========================================================= */

  let datePicker = null;

  let chosenDate = "";
  let chosenTime = "";

  let additionalServices = [];

  let availabilityBlocks = [];
  let blockedWeekdays = [];

  let requestNumber = 0;

  let timeSlotsContainer = null;

  let isBooking = false;


  /* =========================================================
     5. DOM HELPERS
  ========================================================= */

  const byId = id =>
    document.getElementById(id);

  function getValue(id) {
    return (byId(id)?.value || "").trim();
  }

  function getNameInput() {
    return byId("clientName") || byId("name");
  }

  function getPhoneInput() {
    return byId("clientPhone") || byId("phone");
  }

  function getClientName() {
    return (getNameInput()?.value || "").trim();
  }

  function getClientPhone() {
    return (getPhoneInput()?.value || "").trim();
  }

  function showMessage(message) {
    window.alert(message);
  }

  function setStatus(message) {
    if (!timeSlotsContainer) return;

    let status = timeSlotsContainer.querySelector(
      ".availability-message"
    );

    if (!status) {
      status = document.createElement("p");
      status.className = "availability-message";
      status.setAttribute("role", "status");

      timeSlotsContainer.prepend(status);
    }

    status.textContent = message;
  }

  function clearTimeSlots() {
    if (!timeSlotsContainer) return;

    timeSlotsContainer
      .querySelectorAll(".time-slot")
      .forEach(button => button.remove());
  }


  /* =========================================================
     6. DATE AND TIME HELPERS
  ========================================================= */

  function timeToMinutes(value) {
    if (!value) return NaN;

    const text = String(value).trim();

    let match = text.match(
      /^(\d{1,2}):(\d{2})(?::\d{2})?$/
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

    match = text.match(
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

  function minutesToTime(minutes) {
    const hours24 = Math.floor(minutes / 60);
    const minutePart = minutes % 60;

    const ampm = hours24 >= 12 ? "PM" : "AM";

    const hours12 = hours24 % 12 || 12;

    return (
      `${hours12}:` +
      `${String(minutePart).padStart(2, "0")} ` +
      ampm
    );
  }

  function getLocalDateString(date = new Date()) {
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

  function rangesOverlap(aStart, aEnd, bStart, bEnd) {
    return aStart < bEnd && aEnd > bStart;
  }

  function isPastTime(dateString, timeString) {
    const today = getLocalDateString();

    if (dateString < today) return true;
    if (dateString > today) return false;

    const now = new Date();

    const currentMinutes =
      now.getHours() * 60 + now.getMinutes();

    return timeToMinutes(timeString) <= currentMinutes;
  }


  /* =========================================================
     7. SERVICE DURATION
  ========================================================= */

  function getDurationForService(service) {
    return Number(SERVICE_DURATIONS[service]) || 0;
  }

  function getAppointmentDurationHours() {
    let total = getDurationForService(
      getValue("serviceSelect")
    );

    additionalServices.forEach(item => {
      total += getDurationForService(item.service);
    });

    return total;
  }

  function getOccupiedSlotMinutes(startTime, durationHours) {
    const start = timeToMinutes(startTime);

    if (!Number.isFinite(start)) {
      return [];
    }

    const durationMinutes =
      Math.ceil(
        durationHours * 60 / SLOT_LENGTH
      ) * SLOT_LENGTH;

    const count = durationMinutes / SLOT_LENGTH;

    return Array.from(
      { length: count },
      (_, index) => start + index * SLOT_LENGTH
    );
  }


  /* =========================================================
     8. CONNECT SUPABASE
  ========================================================= */

  function connectSupabase() {
    if (!window.supabase?.createClient) {
      console.error("Supabase library did not load.");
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

    availabilityBlocks = blocksResult.data || [];

    blockedWeekdays =
      (weekdaysResult.data || [])
        .map(row => Number(row.weekday))
        .filter(day =>
          Number.isInteger(day) &&
          day >= 0 &&
          day <= 6
        );
  }


  /* =========================================================
     10. DATE BLOCKS
  ========================================================= */

  function getBlocksForDate(dateString) {
    return availabilityBlocks.filter(
      block => block.blocked_date === dateString
    );
  }

  function isDateUnavailable(dateString) {
    if (!dateString) return true;

    const day = dateFromString(dateString).getDay();

    if (dateString >= SCHEDULE_START) {
      if (CLOSED_DAYS.includes(day)) {
        return true;
      }

      if (!OPEN_DAYS.includes(day)) {
        return true;
      }

      // Database weekday blocks apply to Saturday.
      // Wednesday and Thursday are 9 AM-only days.
      if (
        day === 6 &&
        blockedWeekdays.includes(day)
      ) {
        return true;
      }
    }

    return getBlocksForDate(dateString).some(
      block => block.all_day === true
    );
  }

  function isDateBlockOverlapping(
    dateString,
    start,
    end
  ) {
    return getBlocksForDate(dateString).some(block => {
      if (block.all_day === true) {
        return true;
      }

      const blockStart =
        timeToMinutes(block.start_time);

      const blockEnd =
        timeToMinutes(block.end_time);

      if (
        !Number.isFinite(blockStart) ||
        !Number.isFinite(blockEnd)
      ) {
        return false;
      }

      return rangesOverlap(
        start,
        end,
        blockStart,
        blockEnd
      );
    });
  }


  /* =========================================================
     11. EXISTING APPOINTMENTS
  ========================================================= */

  async function getBookedAppointments() {
    if (!db) {
      throw new Error("Supabase is not connected.");
    }

    const { data, error } = await db
      .from("appointments")
      .select("*");

    if (error) throw error;

    const bookedByDate = {};

    (data || []).forEach(row => {
      if (!row.date) return;

      const status =
        String(row.status || "active").toLowerCase();

      if (
        ["cancelled", "canceled", "deleted"].includes(status)
      ) {
        return;
      }

      if (!bookedByDate[row.date]) {
        bookedByDate[row.date] = [];
      }

      let occupiedMinutes = [];

      if (
        Array.isArray(row.blocked_times) &&
        row.blocked_times.length
      ) {
        occupiedMinutes = row.blocked_times
          .map(timeToMinutes)
          .filter(Number.isFinite);
      } else if (row.time) {
        const duration =
          Number(row.duration) ||
          getDurationForService(row.service) ||
          1;

        occupiedMinutes = getOccupiedSlotMinutes(
          row.time,
          duration
        );
      }

      bookedByDate[row.date].push(
        ...occupiedMinutes
      );
    });

    return bookedByDate;
  }


  /* =========================================================
     12. ALLOWED START TIMES
  ========================================================= */

  function isAllowedStart(dateString, startMinutes) {
    const day = dateFromString(dateString).getDay();

    if (dateString >= SCHEDULE_START) {
      // Wednesday and Thursday: 9 AM only.
      if (NINE_AM_ONLY_DAYS.includes(day)) {
        return startMinutes === OPEN_TIME;
      }

      // Saturday: 9 AM through 8 PM.
      if (day === 6) {
        return (
          startMinutes >= OPEN_TIME &&
          startMinutes <= LAST_START_TIME
        );
      }

      return false;
    }

    // Schedule before November 16, 2026.
    return (
      startMinutes >= OPEN_TIME &&
      startMinutes <= LAST_START_TIME &&
      !CLOSED_DAYS.includes(day)
    );
  }


  /* =========================================================
     13. TIME SLOT BUTTON
  ========================================================= */

  function createTimeButton(
    time,
    disabled,
    isBooked
  ) {
    const button = document.createElement("button");

    button.type = "button";
    button.className = "time-slot";
    button.textContent = time;
    button.disabled = disabled;

    if (isBooked) {
      button.classList.add("booked");
    }

    if (chosenTime === time && !disabled) {
      button.classList.add("selected");
    }

    button.addEventListener("click", () => {
      if (button.disabled) return;

      chosenTime = time;

      timeSlotsContainer
        .querySelectorAll(".time-slot")
        .forEach(item => {
          item.classList.remove("selected");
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
    preserveSelectedTime = false
  ) {
    const thisRequest = ++requestNumber;

    const oldTime =
      preserveSelectedTime ? chosenTime : "";

    if (!preserveSelectedTime) {
      chosenTime = "";
    }

    if (!timeSlotsContainer) return;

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

    const durationHours =
      getAppointmentDurationHours();

    if (durationHours <= 0) {
      setStatus(
        "Please select a service before choosing a time."
      );
      return;
    }

    setStatus("Loading available times...");

    try {
      const bookedByDate =
        await getBookedAppointments();

      if (thisRequest !== requestNumber) return;

      const bookedSet = new Set(
        bookedByDate[dateString] || []
      );

      const day = dateFromString(dateString).getDay();

      const startTimes = [];

      if (
        dateString >= SCHEDULE_START &&
        NINE_AM_ONLY_DAYS.includes(day)
      ) {
        startTimes.push(OPEN_TIME);
      } else {
        for (
          let start = OPEN_TIME;
          start <= LAST_START_TIME;
          start += SLOT_LENGTH
        ) {
          startTimes.push(start);
        }
      }

      const durationMinutes =
        Math.ceil(
          durationHours * 60 / SLOT_LENGTH
        ) * SLOT_LENGTH;

      let oldTimeAvailable = false;

      startTimes.forEach(start => {
        const time = minutesToTime(start);

        const end = start + durationMinutes;

        const occupiedMinutes =
          getOccupiedSlotMinutes(
            time,
            durationHours
          );

        const bookingConflict =
          occupiedMinutes.some(
            minute => bookedSet.has(minute)
          );

        const blocked =
          isDateBlockOverlapping(
            dateString,
            start,
            end
          );

        const tooLate = end > CLOSE_TIME;

        const past = isPastTime(dateString, time);

        const allowed =
          isAllowedStart(dateString, start);

        const disabled =
          bookingConflict ||
          blocked ||
          tooLate ||
          past ||
          !allowed;

        if (time === oldTime && !disabled) {
          oldTimeAvailable = true;
        }

        timeSlotsContainer.appendChild(
          createTimeButton(
            time,
            disabled,
            bookingConflict || blocked || tooLate || past
          )
        );
      });

      chosenTime =
        oldTimeAvailable ? oldTime : "";

      if (chosenTime) {
        timeSlotsContainer
          .querySelectorAll(".time-slot")
          .forEach(button => {
            if (button.textContent === chosenTime) {
              button.classList.add("selected");
            }
          });
      }

      const available =
        timeSlotsContainer.querySelectorAll(
          ".time-slot:not(:disabled)"
        );

      if (available.length === 0) {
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
        "Could not load appointment times:",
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
      console.error(
        "The #appointmentDate input was not found."
      );
      return;
    }

    if (typeof window.flatpickr !== "function") {
      console.error(
        "Flatpickr is not loaded. Check index.html."
      );
      return;
    }

    if (input._flatpickr) {
      input._flatpickr.destroy();
    }

    datePicker = window.flatpickr(input, {
      dateFormat: "Y-m-d",
      minDate: "today",
      disableMobile: true,

      // Calendar opens when the customer clicks the input.
      inline: false,
      static: false,
      position: "below",

      disable: [
        function (date) {
          return isDateUnavailable(
            getLocalDateString(date)
          );
        }
      ],

      onReady: function (
        selectedDates,
        dateString,
        instance
      ) {
        instance.calendarContainer.classList.add(
          "eliana-calendar"
        );
      },

      onChange: function (
        selectedDates,
        dateString
      ) {
        chosenDate = dateString;
        chosenTime = "";

        renderAvailableTimes(dateString);
      }
    });
  }


  /* =========================================================
     16. CALENDAR OPEN / CLOSE
  ========================================================= */

  window.openAvailabilityPopup = function () {
    if (!datePicker) {
      console.error("Calendar has not initialized.");
      return;
    }

    datePicker.open();
  };

  window.closeAvailabilityPopup = function () {
    if (datePicker) {
      datePicker.close();
    }

    document.body.classList.remove("lock-scroll");
  };


  /* =========================================================
     17. CONFIRM DATE AND TIME
  ========================================================= */

  window.confirmSelectedDateTime = function () {
    if (!chosenDate) {
      showMessage("Please select an appointment date.");
      return;
    }

    if (!chosenTime) {
      showMessage("Please select an appointment time.");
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

  function renderAdditionalServices() {
    const container =
      byId("selectedAdditionalServices");

    if (!container) return;

    container.replaceChildren();

    additionalServices.forEach((item, index) => {
      const row = document.createElement("div");

      row.className = "selected-additional-service";

      const label = document.createElement("span");

      label.textContent = [
        item.service,
        item.polish,
        item.design
      ].filter(Boolean).join(" • ");

      const remove = document.createElement("button");

      remove.type = "button";
      remove.textContent = "×";
      remove.setAttribute(
        "aria-label",
        `Remove ${item.service}`
      );

      remove.addEventListener("click", () => {
        additionalServices.splice(index, 1);

        renderAdditionalServices();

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
    const service = getValue("additionalServiceType");

    if (!service) {
      showMessage("Please select an additional service.");
      return;
    }

    additionalServices.push({
      service,

      polish: getValue("additionalPolishSelect"),

      design: getValue("additionalDesignSelect")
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

    renderAdditionalServices();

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
        "Booking system is not connected. Please refresh."
      );
      return;
    }

    const name = getClientName();
    const phone = getClientPhone();

    const service = getValue("serviceSelect");
    const polish = getValue("polishSelect");
    const design = getValue("designSelect");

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
        "Please select an appointment date and time."
      );
      return;
    }

    if (isPastTime(chosenDate, chosenTime)) {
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

      await loadAvailability();

      if (isDateUnavailable(chosenDate)) {
        showMessage(
          "This date is unavailable. Please choose another date."
        );
        return;
      }

      const start = timeToMinutes(chosenTime);

      const durationHours =
        getAppointmentDurationHours();

      const durationMinutes =
        Math.ceil(
          durationHours * 60 / SLOT_LENGTH
        ) * SLOT_LENGTH;

      const end = start + durationMinutes;

      if (!isAllowedStart(chosenDate, start)) {
        showMessage(
          "That start time is not available on this day."
        );
        return;
      }

      if (end > CLOSE_TIME) {
        showMessage(
          "This appointment would end after closing. Choose an earlier time."
        );
        return;
      }

      if (
        isDateBlockOverlapping(
          chosenDate,
          start,
          end
        )
      ) {
        await renderAvailableTimes(chosenDate);

        showMessage(
          "That time overlaps a blocked period. Please choose another time."
        );
        return;
      }

      const bookedByDate =
        await getBookedAppointments();

      const bookedSet = new Set(
        bookedByDate[chosenDate] || []
      );

      const occupiedMinutes =
        getOccupiedSlotMinutes(
          chosenTime,
          durationHours
        );

      if (
        occupiedMinutes.some(
          minute => bookedSet.has(minute)
        )
      ) {
        await renderAvailableTimes(chosenDate);

        showMessage(
          "That time was just booked. Please choose another time."
        );
        return;
      }

      const blockedTimes =
        occupiedMinutes.map(minutesToTime);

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

        additional_services: additionalServices,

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

      const successPopup = byId("bookingPopup");

      if (successPopup) {
        successPopup.style.display = "flex";
      } else {
        showMessage("Your appointment has been booked!");
      }

      [
        "serviceSelect",
        "polishSelect",
        "designSelect",
        "appointmentDate"
      ].forEach(id => {
        if (byId(id)) {
          byId(id).value = "";
        }
      });

      const nameInput = getNameInput();
      const phoneInput = getPhoneInput();

      if (nameInput) nameInput.value = "";
      if (phoneInput) phoneInput.value = "";

      chosenDate = "";
      chosenTime = "";
      additionalServices = [];

      renderAdditionalServices();

      if (datePicker) {
        datePicker.clear();
      }

      if (timeSlotsContainer) {
        timeSlotsContainer.replaceChildren();
      }

      setStatus(
        "Select an available date to see appointment times."
      );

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
     21. FORM FIELD EVENTS
  ========================================================= */

  function bindBookingFields() {
    [
      "serviceSelect",
      "polishSelect",
      "designSelect"
    ].forEach(id => {
      const element = byId(id);

      if (!element) return;

      if (element.dataset.bookingBound === "true") {
        return;
      }

      element.dataset.bookingBound = "true";

      element.addEventListener("change", () => {
        // Keep the selected date and time when the
        // customer changes polish or design.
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
    const nav = document.querySelector("nav");

    const menuButton =
      document.querySelector(".mobile-menu-btn");

    if (!nav) return;

    const isOpen =
      nav.classList.toggle("mobile-open");

    document.body.classList.toggle(
      "menu-open",
      isOpen
    );

    if (menuButton) {
      menuButton.textContent =
        isOpen ? "✕" : "☰";

      menuButton.setAttribute(
        "aria-expanded",
        String(isOpen)
      );
    }
  };

  function bindMobileNavigation() {
    const nav = document.querySelector("nav");

    const menuButton =
      document.querySelector(".mobile-menu-btn");

    if (menuButton) {
      menuButton.setAttribute(
        "aria-expanded",
        "false"
      );
    }

    document.querySelectorAll("nav a")
      .forEach(link => {
        if (link.dataset.bookingNavBound === "true") {
          return;
        }

        link.dataset.bookingNavBound = "true";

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
  }


  /* =========================================================
     23. INITIALIZE
  ========================================================= */

  async function startBookingSystem() {
    timeSlotsContainer = byId("timeSlots");

    // Connect Supabase first.
    connectSupabase();

    // Create the calendar even if Supabase fails.
    initializeCalendar();

    bindBookingFields();
    bindMobileNavigation();
    renderAdditionalServices();

    if (!db) {
      setStatus(
        "Booking connection is unavailable. Please refresh the page."
      );
      return;
    }

    try {
      await loadAvailability();

      // Refresh calendar after database availability loads.
      // This updates disabled dates without destroying
      // or recreating the Flatpickr instance.
      if (datePicker) {
        datePicker.set(
          "disable",
          [
            function (date) {
              return isDateUnavailable(
                getLocalDateString(date)
              );
            }
          ]
        );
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
        "Availability settings could not be loaded. Please refresh."
      );
    }
  }


  /* =========================================================
     24. START WHEN PAGE IS READY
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
