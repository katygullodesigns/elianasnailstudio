/* =========================================================
   ELIANA'S NAIL STUDIO
   COMPLETE BOOKING SYSTEM

   Matches the supplied index.html.

   Schedule:
   Wednesday: 9:00 AM only
   Thursday:  9:00 AM only
   Saturday:  9:00 AM - 8:00 PM start times

   Sunday, Monday, Tuesday, Friday: Closed

   Polish and design do not add appointment duration.
   Existing Supabase appointments are preserved.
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

  const OPEN_MINUTES = 9 * 60;
  const LAST_START_MINUTES = 20 * 60;
  const CLOSE_MINUTES = 20 * 60 + 30;

  const SLOT_MINUTES = 30;

  const CLOSED_WEEKDAYS = [0, 1, 2, 5];

  const NINE_AM_ONLY_DAYS = [3, 4];

  const OPEN_DAYS = [3, 4, 6];


  /* =========================================================
     3. SERVICE DURATIONS
  ========================================================= */

  const SERVICE_HOURS = {
    Manicure: 1.5,
    Pedicure: 2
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

  const byId = id =>
    document.getElementById(id);


  const valueOf = id =>
    (byId(id)?.value || "").trim();


  function setMessage(message) {
    const element = byId("message");

    if (element) {
      element.textContent = message;
    }
  }


  function showMessage(message) {
    setMessage(message);
    window.alert(message);
  }


  function setAvailabilityMessage(message) {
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

    timeContainer
      .querySelectorAll(".time-slot")
      .forEach(button => button.remove());
  }


  /* =========================================================
     6. DATE AND TIME HELPERS
  ========================================================= */

  function toMinutes(value) {
    if (value == null || value === "") {
      return NaN;
    }

    const text = String(value).trim();

    // 24-hour format: 09:30 or 09:30:00
    let match = text.match(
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

    // 12-hour format: 9:30 AM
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


  function overlaps(startA, endA, startB, endB) {
    return startA < endB && endA > startB;
  }


  function isPast(dateString, timeString) {
    const today = localDateString();

    if (dateString < today) {
      return true;
    }

    if (dateString > today) {
      return false;
    }

    const now = new Date();

    const currentMinutes =
      now.getHours() * 60 + now.getMinutes();

    return toMinutes(timeString) <= currentMinutes;
  }


  /* =========================================================
     7. APPOINTMENT DURATION

     Polish and design are ignored for duration.

     Manicure = 1.5 hours
     Pedicure = 2 hours

     Additional services add their service duration.
  ========================================================= */

  function getServiceHours(service) {
    return Number(SERVICE_HOURS[service]) || 0;
  }


  function appointmentHours() {
    let total = getServiceHours(
      valueOf("serviceSelect")
    );

    extraServices.forEach(item => {
      total += getServiceHours(item.service);
    });

    return total;
  }


  function getOccupiedMinutes(startTime, hours) {
    const start = toMinutes(startTime);

    if (!Number.isFinite(start) || hours <= 0) {
      return [];
    }

    const durationMinutes =
      Math.ceil(
        hours * 60 / SLOT_MINUTES
      ) * SLOT_MINUTES;

    const count =
      durationMinutes / SLOT_MINUTES;

    return Array.from(
      { length: count },
      (_, index) =>
        start + index * SLOT_MINUTES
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

    // Refresh calendar disabled dates after loading.
    if (datePicker) {
      datePicker.redraw();
    }
  }


  /* =========================================================
     10. DATE BLOCKS
  ========================================================= */

  function blocksForDate(dateString) {
    return dateBlocks.filter(block => {
      const blockedDate =
        block.blocked_date ||
        block.date;

      return blockedDate === dateString;
    });
  }


  function isDateUnavailable(dateString) {
    if (!dateString) return true;

    const day =
      dateFromString(dateString).getDay();

    if (dateString >= WEEKLY_SCHEDULE_START) {
      if (CLOSED_WEEKDAYS.includes(day)) {
        return true;
      }

      if (!OPEN_DAYS.includes(day)) {
        return true;
      }

      // Respect database weekday blocks on Saturday.
      // Wednesday and Thursday are the 9 AM-only days.
      if (
        day === 6 &&
        databaseClosedDays.includes(day)
      ) {
        return true;
      }
    }

    // Respect date-specific all-day blocks.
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
  ========================================================= */

  async function getBookedByDate() {
    if (!db) {
      throw new Error("Supabase is not connected.");
    }

    const { data, error } = await db
      .from("appointments")
      .select("*");

    if (error) {
      throw error;
    }

    const bookedByDate = {};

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

      if (!bookedByDate[row.date]) {
        bookedByDate[row.date] = [];
      }

      let occupied = [];

      // Existing records with blocked_times.
      if (
        Array.isArray(row.blocked_times) &&
        row.blocked_times.length
      ) {
        occupied = row.blocked_times
          .map(toMinutes)
          .filter(Number.isFinite);
      } else if (row.time) {
        // Older records without blocked_times.
        const duration =
          Number(row.duration) ||
          getServiceHours(row.service) ||
          1;

        occupied = getOccupiedMinutes(
          row.time,
          duration
        );
      }

      bookedByDate[row.date].push(...occupied);
    });

    return bookedByDate;
  }


  /* =========================================================
     12. VALIDATE START TIMES
  ========================================================= */

  function isAllowedStart(dateString, startMinutes) {
    const day =
      dateFromString(dateString).getDay();

    if (dateString >= WEEKLY_SCHEDULE_START) {
      // Wednesday and Thursday: 9 AM only.
      if (NINE_AM_ONLY_DAYS.includes(day)) {
        return startMinutes === OPEN_MINUTES;
      }

      // Saturday: 9 AM through 8 PM.
      if (day === 6) {
        return (
          startMinutes >= OPEN_MINUTES &&
          startMinutes <= LAST_START_MINUTES
        );
      }

      return false;
    }

    // Dates before the new schedule start.
    return (
      startMinutes >= OPEN_MINUTES &&
      startMinutes <= LAST_START_MINUTES &&
      !CLOSED_WEEKDAYS.includes(day)
    );
  }


  /* =========================================================
     13. CREATE TIME SLOT BUTTON
  ========================================================= */

  function makeSlotButton(time, disabled, booked) {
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
        .forEach(slot => {
          slot.classList.remove("selected");
        });

      button.classList.add("selected");

      setMessage("");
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
    const version = ++requestVersion;

    const previousTime =
      preserveSelectedTime ? chosenTime : "";

    if (!preserveSelectedTime) {
      chosenTime = "";
    }

    if (!timeContainer) return;

    clearTimeSlots();

    if (!dateString) {
      setAvailabilityMessage(
        "Select an available date to see appointment times."
      );

      return;
    }

    if (isDateUnavailable(dateString)) {
      chosenTime = "";

      setAvailabilityMessage(
        "This date is unavailable. Please choose another date."
      );

      return;
    }

    const hours = appointmentHours();

    if (hours <= 0) {
      setAvailabilityMessage(
        "Please select a service to see available times."
      );

      return;
    }

    setAvailabilityMessage(
      "Loading available times..."
    );

    try {
      const bookedByDate =
        await getBookedByDate();

      if (version !== requestVersion) {
        return;
      }

      const bookedSet = new Set(
        bookedByDate[dateString] || []
      );

      const day =
        dateFromString(dateString).getDay();

      let startTimes = [];

      if (
        dateString >= WEEKLY_SCHEDULE_START &&
        NINE_AM_ONLY_DAYS.includes(day)
      ) {
        startTimes = [OPEN_MINUTES];
      } else {
        for (
          let start = OPEN_MINUTES;
          start <= LAST_START_MINUTES;
          start += SLOT_MINUTES
        ) {
          startTimes.push(start);
        }
      }

      const durationMinutes =
        Math.ceil(
          hours * 60 / SLOT_MINUTES
        ) * SLOT_MINUTES;

      let selectedTimeStillAvailable = false;

      startTimes.forEach(start => {
        const time = toDisplayTime(start);

        const end =
          start + durationMinutes;

        const occupied =
          getOccupiedMinutes(time, hours);

        const bookedConflict =
          occupied.some(minute =>
            bookedSet.has(minute)
          );

        const blocked =
          dateSpecificBlockOverlaps(
            dateString,
            start,
            end
          );

        const tooLate =
          end > CLOSE_MINUTES;

        const past =
          isPast(dateString, time);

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
          selectedTimeStillAvailable = true;
        }

        timeContainer.appendChild(
          makeSlotButton(
            time,
            disabled,
            bookedConflict || blocked || tooLate || past
          )
        );
      });

      chosenTime =
        selectedTimeStillAvailable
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
        setAvailabilityMessage(
          "No appointment times are available on this date."
        );
      } else {
        setAvailabilityMessage(
          "Select an available appointment time."
        );
      }

    } catch (error) {
      console.error(
        "Could not load available times:",
        error
      );

      setAvailabilityMessage(
        "Could not load appointment times. Please try again."
      );
    }
  }


  /* =========================================================
     15. INITIALIZE CALENDAR
  ========================================================= */

  function initializeCalendar() {
    const input = byId("appointmentDate");

    if (!input) {
      console.error(
        "Calendar input #appointmentDate was not found."
      );

      return;
    }

    if (typeof window.flatpickr !== "function") {
      console.error(
        "Flatpickr did not load. Check the script in index.html."
      );

      return;
    }

    // Destroy only if this input already has a calendar.
    if (input._flatpickr) {
      input._flatpickr.destroy();
    }

    datePicker = window.flatpickr(input, {
      dateFormat: "Y-m-d",

      minDate: "today",

      disableMobile: true,

      // Calendar opens when the input is clicked.
      inline: false,

      static: false,

      position: "below",

      disable: [
        function(date) {
          const dateString =
            localDateString(date);

          return isDateUnavailable(dateString);
        }
      ],

      onReady: function(
        selectedDates,
        dateString,
        instance
      ) {
        instance.calendarContainer.classList.add(
          "eliana-calendar"
        );
      },

      onChange: function(
        selectedDates,
        dateString
      ) {
        chosenDate = dateString;

        chosenTime = "";

        setMessage("");

        renderAvailableTimes(dateString);
      }
    });
  }


  /* =========================================================
     16. ADDITIONAL SERVICES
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


  window.openAdditionalServicePopup = function() {
    const popup =
      byId("additionalServicePopup");

    if (popup) {
      popup.style.display = "flex";
    }
  };


  window.closeAdditionalServicePopup = function() {
    const popup =
      byId("additionalServicePopup");

    if (popup) {
      popup.style.display = "none";
    }
  };


  window.saveAdditionalServiceOptions = function() {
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
      const element = byId(id);

      if (element) {
        element.value = "";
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
     17. SUCCESS POPUP
  ========================================================= */

  window.closePopup = function() {
    const popup = byId("bookingPopup");

    if (popup) {
      popup.style.display = "none";
    }
  };


  /* =========================================================
     18. BOOK APPOINTMENT
  ========================================================= */

  window.bookAppointment = async function() {
    if (isBooking) return;

    if (!db) {
      showMessage(
        "Booking system is not connected. Please refresh the page."
      );

      return;
    }

    const name =
      valueOf("clientName");

    const phone =
      valueOf("clientPhone");

    const service =
      valueOf("serviceSelect");

    const polish =
      valueOf("polishSelect");

    const design =
      valueOf("designSelect");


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

      // Reload blocked dates and times before saving.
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
        Math.ceil(
          hours * 60 / SLOT_MINUTES
        ) * SLOT_MINUTES;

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
        dateSpecificBlockOverlaps(
          chosenDate,
          start,
          end
        )
      ) {
        await renderAvailableTimes(chosenDate);

        showMessage(
          "That time is blocked. Please choose another time."
        );

        return;
      }


      // Check existing appointments again.
      const bookedByDate =
        await getBookedByDate();

      const occupied =
        getOccupiedMinutes(
          chosenTime,
          hours
        );

      const bookedSet = new Set(
        bookedByDate[chosenDate] || []
      );

      const conflict =
        occupied.some(minute =>
          bookedSet.has(minute)
        );

      if (conflict) {
        await renderAvailableTimes(chosenDate);

        showMessage(
          "That appointment was just booked. Please choose another time."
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


      const popup =
        byId("bookingPopup");

      if (popup) {
        popup.style.display = "flex";
      } else {
        showMessage(
          "Your appointment has been booked!"
        );
      }


      // Reset booking form after successful booking.
      [
        "clientName",
        "clientPhone",
        "serviceSelect",
        "polishSelect",
        "designSelect"
      ].forEach(id => {
        const element = byId(id);

        if (element) {
          element.value = "";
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

      setAvailabilityMessage(
        "Select an available date to see appointment times."
      );

      setMessage("");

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
     19. FORM FIELD EVENTS
  ========================================================= */

  function bindBookingFields() {
    [
      "serviceSelect",
      "polishSelect",
      "designSelect"
    ].forEach(id => {
      const element = byId(id);

      if (!element) return;

      element.addEventListener("change", () => {
        if (chosenDate) {
          // Preserve the chosen date and selected time
          // if the time remains available.
          renderAvailableTimes(
            chosenDate,
            true
          );
        }
      });
    });
  }


  /* =========================================================
     20. MOBILE NAVIGATION
  ========================================================= */

  window.toggleMenu = function() {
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

    if (menuButton) {
      menuButton.setAttribute(
        "aria-expanded",
        "false"
      );
    }

    document.querySelectorAll("nav a")
      .forEach(link => {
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
  }


  /* =========================================================
     21. INITIALIZE
  ========================================================= */

  async function startBookingSystem() {
    timeContainer =
      byId("timeSlots");

    // Calendar initializes independently of Supabase.
    initializeCalendar();

    bindBookingFields();

    bindMobileNavigation();

    renderExtraServices();

    connectSupabase();

    if (!db) {
      setAvailabilityMessage(
        "Booking connection is unavailable. Please refresh the page."
      );

      return;
    }

    try {
      await loadAvailability();

      setAvailabilityMessage(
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

      setAvailabilityMessage(
        "Availability could not be loaded. Please refresh the page."
      );
    }
  }


  /* =========================================================
     22. PAGE READY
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
