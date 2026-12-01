const books = [
  { id: "fincher", title: "Дэвид Финчер", pages: 25 },
  { id: "strahi", title: "Чего боялось каждое десятилетие", pages: 27 },
  { id: "lica", title: "Настоящие лица", pages: 21 },
];

const shelf = document.querySelector("#shelf");
const reader = document.querySelector("#reader");
const viewport = document.querySelector("#viewport");
const sheet = document.querySelector("#sheet");
const paper = document.querySelector("#page");
const under = document.querySelector("#under");
const canvas = document.querySelector("#fold");
const context = canvas.getContext("2d");
const previous = document.querySelector("#previous");
const next = document.querySelector("#next");
const count = document.querySelector("#count");
const zoom = document.querySelector("#zoom");
const statusMessage = document.querySelector("#load-status");
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const pageRatio = 2991 / 4233;

let book;
let pageNumber = 1;
let currentImage;
let gesture;
let turning = false;
let zoomed = false;
let renderId = 0;
const pageCache = new Map();

function pageUrl(edition, number) {
  return `guide-${edition.id}-${String(number).padStart(2, "0")}.webp`;
}

function loadImage(edition, number) {
  const url = pageUrl(edition, number);
  if (pageCache.has(url)) return pageCache.get(url);
  const image = new Image();
  const entry = { image, loaded: false };
  image.src = url;
  entry.ready = image.decode().then(() => {
    entry.loaded = true;
    return image;
  }).catch((error) => {
    pageCache.delete(url);
    throw error;
  });
  pageCache.set(url, entry);
  if (pageCache.size > 10) pageCache.delete(pageCache.keys().next().value);
  return entry;
}

function preloadAdjacent() {
  for (const number of [pageNumber - 1, pageNumber + 1]) {
    if (number >= 1 && number <= book.pages) loadImage(book, number).ready.catch(() => {});
  }
}

function resize() {
  if (reader.hidden) return;
  const fitted = Math.max(1, Math.min(viewport.clientWidth - 12, (viewport.clientHeight - 8) * pageRatio));
  const width = zoomed ? Math.max(fitted * 1.8, viewport.clientWidth * 1.3) : fitted;
  sheet.style.width = `${width}px`;
  sheet.style.height = `${width / pageRatio}px`;
}

function setZoom(value) {
  zoomed = value;
  zoom.setAttribute("aria-pressed", String(value));
  zoom.setAttribute("aria-label", value ? "Уместить страницу на экране" : "Увеличить страницу");
  zoom.firstElementChild.textContent = value ? "−" : "＋";
  viewport.classList.toggle("zoomed", value);
  resize();
  if (!value) viewport.scrollTo(0, 0);
}

function usePage(number, image) {
  pageNumber = number;
  currentImage = image;
  paper.src = image.src;
  paper.alt = `${book.title}, страница ${number} из ${book.pages}`;
  count.value = `${number} / ${book.pages}`;
  previous.disabled = number === 1;
  next.disabled = number === book.pages;
  statusMessage.hidden = true;
  preloadAdjacent();
}

function route() {
  renderId++;
  gesture = null;
  turning = false;
  canvas.hidden = true;
  paper.style.visibility = "";
  under.removeAttribute("src");
  book = books.find((edition) => location.hash === `#${edition.id}`);
  shelf.hidden = Boolean(book);
  reader.hidden = !book;
  if (!book) {
    document.title = "Киношные методички";
    return;
  }

  document.title = `${book.title} — Киношные методички`;
  document.querySelector("#book-title").textContent = book.title;
  currentImage = null;
  paper.removeAttribute("src");
  paper.alt = "";
  previous.disabled = next.disabled = true;
  count.value = `1 / ${book.pages}`;
  statusMessage.textContent = "Загружаем страницы…";
  statusMessage.hidden = false;
  setZoom(false);
  const request = renderId;
  loadImage(book, 1).ready.then((image) => {
    if (request === renderId) usePage(1, image);
  }).catch(() => {
    if (request === renderId) statusMessage.textContent = "Страница не загрузилась. Откройте методичку заново.";
  });
}

function polygon(points) {
  context.beginPath();
  points.forEach(([x, y], index) => {
    if (index === 0) context.moveTo(x, y);
    else context.lineTo(x, y);
  });
  context.closePath();
}

function clipSide(points, distance) {
  const result = [];
  for (let index = 0; index < points.length; index++) {
    const from = points[index];
    const to = points[(index + 1) % points.length];
    const a = distance(from);
    const b = distance(to);
    if (a >= 0) result.push(from);
    if ((a >= 0) !== (b >= 0)) {
      const ratio = a / (a - b);
      result.push([from[0] + (to[0] - from[0]) * ratio, from[1] + (to[1] - from[1]) * ratio]);
    }
  }
  return result;
}

function drawFold(turn, distance, heightOffset) {
  const { width, height, direction, edge } = turn;
  const anchor = [direction === 1 ? width : 0, edge ? height : 0];
  const dx = direction * Math.max(distance, .6);
  const length = Math.hypot(dx, heightOffset);
  const nx = dx / length;
  const ny = -heightOffset / length;
  const mx = anchor[0] - dx / 2;
  const my = anchor[1] + heightOffset / 2;
  const signed = ([x, y]) => (x - mx) * nx + (y - my) * ny;
  const corners = [[0, 0], [width, 0], [width, height], [0, height]];
  const flat = clipSide(corners, (point) => -signed(point));
  const bent = clipSide(corners, signed).map(([x, y]) => {
    const offset = 2 * signed([x, y]);
    return [x - nx * offset, y - ny * offset];
  });

  context.clearRect(0, 0, width, height);
  context.save();
  polygon(flat);
  context.clip();
  context.drawImage(currentImage, 0, 0, width, height);
  context.restore();

  const shadowWidth = Math.min(42, Math.max(6, distance / 4));
  const shadow = context.createLinearGradient(mx, my, mx + nx * shadowWidth, my + ny * shadowWidth);
  shadow.addColorStop(0, "#0008");
  shadow.addColorStop(1, "#0000");
  context.save();
  polygon(clipSide(corners, signed));
  context.clip();
  context.fillStyle = shadow;
  context.fillRect(0, 0, width, height);
  context.restore();

  context.save();
  polygon(bent);
  context.clip();
  context.transform(1 - 2 * nx * nx, -2 * nx * ny, -2 * nx * ny, 1 - 2 * ny * ny,
    2 * (mx * nx + my * ny) * nx, 2 * (mx * nx + my * ny) * ny);
  context.drawImage(currentImage, 0, 0, width, height);
  context.restore();

  context.save();
  polygon(bent);
  context.clip();
  context.fillStyle = "#ede6d7dc";
  context.fillRect(0, 0, width, height);
  const curl = context.createLinearGradient(mx, my, mx - nx * shadowWidth * 1.6, my - ny * shadowWidth * 1.6);
  curl.addColorStop(0, "#332b249e");
  curl.addColorStop(.24, "#e5d7bc58");
  curl.addColorStop(.53, "#fff9ec54");
  curl.addColorStop(1, "#fff9ec00");
  context.fillStyle = curl;
  context.fillRect(0, 0, width, height);
  context.restore();
}

function showFold(turn) {
  const rect = sheet.getBoundingClientRect();
  const scale = Math.min(devicePixelRatio || 1, 2);
  turn.width = rect.width;
  turn.height = rect.height;
  canvas.width = Math.round(rect.width * scale);
  canvas.height = Math.round(rect.height * scale);
  context.setTransform(canvas.width / rect.width, 0, 0, canvas.height / rect.height, 0, 0);
  under.src = turn.target.image.src;
  paper.style.visibility = "hidden";
  canvas.hidden = false;
  turn.drawn = true;
}

function clearFold() {
  canvas.hidden = true;
  paper.style.visibility = "";
  turning = false;
}

async function settle(turn, advance) {
  turning = true;
  const request = renderId;
  if (advance && !turn.target.loaded) {
    try {
      await turn.target.ready;
    } catch {
      if (request === renderId) {
        clearFold();
        statusMessage.textContent = "Страница не загрузилась. Попробуйте ещё раз.";
        statusMessage.hidden = false;
      }
      return;
    }
  }
  if (request !== renderId) return;
  if (zoomed || reducedMotion.matches || !context || (!advance && !turn.drawn)) {
    if (advance) usePage(turn.number, turn.target.image);
    clearFold();
    return;
  }

  if (!turn.drawn) showFold(turn);
  const from = turn.distance || 0;
  const start = performance.now();
  const end = advance ? turn.width * 2.08 : 0;
  const duration = advance ? 420 : 220;
  const animate = (now) => {
    if (request !== renderId) return;
    const progress = Math.min(1, (now - start) / duration);
    const eased = 1 - (1 - progress) ** 3;
    drawFold(turn, from + (end - from) * eased, (turn.offset || 0) * (1 - eased));
    if (progress < 1) {
      requestAnimationFrame(animate);
      return;
    }
    if (advance) usePage(turn.number, turn.target.image);
    clearFold();
  };
  requestAnimationFrame(animate);
}

function makeTurn(direction, edge) {
  const number = pageNumber + direction;
  if (number < 1 || number > book.pages) return null;
  const target = loadImage(book, number);
  target.ready.catch(() => {});
  return { direction, edge, number, target };
}

function step(direction) {
  if (!currentImage || turning || gesture) return;
  const turn = makeTurn(direction, true);
  if (turn) settle(turn, true);
}

sheet.addEventListener("pointerdown", (event) => {
  if (!event.isPrimary || event.button !== 0 || !currentImage || zoomed || turning || gesture) return;
  const rect = sheet.getBoundingClientRect();
  gesture = { id: event.pointerId, x: event.clientX, y: event.clientY, edge: event.clientY - rect.top > rect.height / 2, time: performance.now() };
  sheet.setPointerCapture(event.pointerId);
});

sheet.addEventListener("pointermove", (event) => {
  if (!gesture || event.pointerId !== gesture.id) return;
  const travel = gesture.x - event.clientX;
  const rise = event.clientY - gesture.y;
  if (!gesture.turn && Math.abs(travel) > 8 && Math.abs(travel) > Math.abs(rise) * .75) {
    gesture.turn = makeTurn(travel > 0 ? 1 : -1, gesture.edge);
  }
  const turn = gesture.turn;
  if (!turn) return;
  turn.distance = Math.max(0, travel * turn.direction);
  const towardInterior = turn.edge ? Math.min(0, rise) : Math.max(0, rise);
  turn.offset = Math.sign(towardInterior) * Math.min(Math.abs(towardInterior), turn.distance * .62);
  if (!turn.target.loaded || reducedMotion.matches || !context) return;
  if (!turn.drawn) showFold(turn);
  drawFold(turn, turn.distance, turn.offset);
});

function endGesture(event) {
  if (!gesture || event.pointerId !== gesture.id) return;
  const { turn, time } = gesture;
  gesture = null;
  if (!turn) return;
  const fast = performance.now() - time < 300 && turn.distance > 32;
  const advance = event.type === "pointerup" && (fast || turn.distance > sheet.clientWidth * .25);
  settle(turn, advance);
}

sheet.addEventListener("pointerup", endGesture);
sheet.addEventListener("pointercancel", endGesture);
sheet.addEventListener("lostpointercapture", endGesture);
previous.addEventListener("click", () => step(-1));
next.addEventListener("click", () => step(1));
zoom.addEventListener("click", () => {
  if (!turning && !gesture) setZoom(!zoomed);
});
document.addEventListener("keydown", (event) => {
  if (!book || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
    event.preventDefault();
    step(event.key === "ArrowLeft" ? -1 : 1);
  }
});

const pluralPageCount = new Intl.PluralRules("ru");
const pageLabels = { one: "страница", few: "страницы", many: "страниц", other: "страницы" };
document.querySelector("#books").innerHTML = books.map((edition) => `
  <a class="book" href="#${edition.id}">
    <div class="book-cover"><img src="${pageUrl(edition, 1)}" alt=""></div>
    <h2>${edition.title}</h2>
    <small>${edition.pages} ${pageLabels[pluralPageCount.select(edition.pages)]}</small>
  </a>`).join("");

document.querySelectorAll(".home").forEach((link) => {
  link.addEventListener("click", (event) => {
    if (window.parent === window || event.button || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    try {
      const wrapper = window.parent.document.getElementById("vframe");
      if (wrapper?.contentWindow !== window) return;
      // Reopen the hub without dropping the Telegram launch fragment in its URL.
      window.parent.location.reload();
      event.preventDefault();
    } catch {
      // The link still works if another site embeds the reader.
    }
  });
});

new ResizeObserver(resize).observe(viewport);
window.addEventListener("hashchange", route);
route();
