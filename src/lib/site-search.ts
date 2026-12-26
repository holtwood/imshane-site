type SearchEntry = {
  type: "blog" | "project";
  title: string;
  description: string;
  url: string;
  date: string;
  tags: string[];
  series?: string;
  headings: string[];
};

let cachedIndex: SearchEntry[] | null = null;
let indexPromise: Promise<SearchEntry[]> | null = null;
let lastFocusedElement: HTMLElement | null = null;
let initialized = false;

async function loadIndex(): Promise<SearchEntry[]> {
  if (cachedIndex) return cachedIndex;
  if (!indexPromise) {
    indexPromise = fetch("/search-index.json")
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<SearchEntry[]>;
      })
      .then((data) => {
        cachedIndex = data;
        return data;
      })
      .catch((error) => {
        indexPromise = null;
        throw error;
      });
  }
  return indexPromise;
}

function scoreEntry(entry: SearchEntry, tokens: string[]): number {
  const title = entry.title.toLowerCase();
  const desc = entry.description.toLowerCase();
  const tags = entry.tags.join(" ").toLowerCase();
  const series = (entry.series ?? "").toLowerCase();
  const headings = entry.headings.join(" ").toLowerCase();

  let total = 0;
  for (const token of tokens) {
    let tokenScore = 0;
    if (title.includes(token)) tokenScore += 10;
    if (tags.includes(token) || series.includes(token)) tokenScore += 6;
    if (headings.includes(token)) tokenScore += 4;
    if (desc.includes(token)) tokenScore += 2;
    if (tokenScore === 0) return 0;
    total += tokenScore;
  }
  return total;
}

function ensureSearchDialog(): {
  dialog: HTMLDialogElement;
  input: HTMLInputElement;
  list: HTMLUListElement;
} {
  const existing = document.getElementById("site-search") as HTMLDialogElement | null;
  if (existing) {
    return {
      dialog: existing,
      input: existing.querySelector<HTMLInputElement>(".search-input")!,
      list: existing.querySelector<HTMLUListElement>(".search-results")!,
    };
  }

  const dialog = document.createElement("dialog");
  dialog.id = "site-search";
  dialog.className = "site-dialog";
  dialog.setAttribute("aria-label", "搜索站内文章与项目");

  const panel = document.createElement("div");
  panel.className = "search-panel";

  const header = document.createElement("div");
  header.className = "search-header";

  const input = document.createElement("input");
  input.type = "text";
  input.inputMode = "search";
  input.className = "search-input";
  input.placeholder = "搜索文章、项目、标签或小节标题…";
  input.setAttribute("aria-label", "搜索关键词");
  input.autocomplete = "off";

  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "search-close";
  closeButton.textContent = "关闭";
  closeButton.setAttribute("aria-label", "关闭搜索");

  const list = document.createElement("ul");
  list.className = "search-results";
  list.setAttribute("aria-label", "搜索结果");

  header.append(input, closeButton);
  panel.append(header, list);
  dialog.appendChild(panel);
  document.body.appendChild(dialog);

  let selectedIndex = -1;

  const setSelected = (nextIndex: number) => {
    const items = list.querySelectorAll<HTMLAnchorElement>(".search-item");
    if (!items.length) {
      selectedIndex = -1;
      return;
    }
    selectedIndex = ((nextIndex % items.length) + items.length) % items.length;
    items.forEach((el, idx) => {
      el.dataset.active = String(idx === selectedIndex);
      if (idx === selectedIndex) el.scrollIntoView({ block: "nearest" });
    });
  };

  const renderMessage = (message: string) => {
    list.replaceChildren();
    const li = document.createElement("li");
    li.className = "search-status";
    li.textContent = message;
    list.appendChild(li);
    selectedIndex = -1;
  };

  const renderResults = (entries: SearchEntry[], query: string) => {
    const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const matches = tokens.length === 0
      ? entries.slice(0, 8)
      : entries
          .map((entry) => ({ entry, score: scoreEntry(entry, tokens) }))
          .filter((item) => item.score > 0)
          .sort((a, b) => b.score - a.score || b.entry.date.localeCompare(a.entry.date))
          .slice(0, 15)
          .map((item) => item.entry);

    if (matches.length === 0) {
      renderMessage(`未找到与「${query.trim()}」匹配的内容`);
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const item of matches) {
      const li = document.createElement("li");
      const link = document.createElement("a");
      link.href = item.url;
      link.className = "search-item";

      const topRow = document.createElement("div");
      topRow.className = "flex items-baseline justify-between gap-3";

      const title = document.createElement("span");
      title.className = "font-medium text-black dark:text-white";
      title.textContent = item.title;

      const meta = document.createElement("span");
      meta.className = "text-xs text-black/60 dark:text-white/70 shrink-0";
      meta.textContent = item.type === "project" ? "项目" : item.date;

      topRow.append(title, meta);
      link.appendChild(topRow);

      if (item.description) {
        const desc = document.createElement("p");
        desc.className = "mt-1 text-xs text-black/60 dark:text-white/70 line-clamp-2";
        desc.textContent = item.description;
        link.appendChild(desc);
      }

      if (item.tags.length > 0) {
        const tags = document.createElement("div");
        tags.className = "mt-1 text-xs text-black/55 dark:text-white/65";
        tags.textContent = item.tags.slice(0, 5).join(" · ");
        link.appendChild(tags);
      }

      link.addEventListener("click", () => dialog.close());
      li.appendChild(link);
      fragment.appendChild(li);
    }

    list.replaceChildren(fragment);
    selectedIndex = -1;
  };

  const runSearch = async () => {
    try {
      const entries = await loadIndex();
      renderResults(entries, input.value);
    } catch {
      renderMessage("搜索索引加载失败，请稍后重试。");
    }
  };

  input.addEventListener("input", () => {
    void runSearch();
  });

  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      dialog.close();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setSelected(selectedIndex + 1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setSelected(selectedIndex <= 0 ? -1 : selectedIndex - 1);
    } else if (event.key === "Enter" && selectedIndex >= 0) {
      const items = list.querySelectorAll<HTMLAnchorElement>(".search-item");
      const target = items[selectedIndex];
      if (target) {
        event.preventDefault();
        dialog.close();
        target.click();
      }
    }
  });

  closeButton.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener("close", () => {
    lastFocusedElement?.focus();
    lastFocusedElement = null;
  });

  return { dialog, input, list };
}

function openSearch(): void {
  const { dialog, input, list } = ensureSearchDialog();
  if (dialog.open) return;
  lastFocusedElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  dialog.showModal();
  input.focus();
  input.select();

  if (!cachedIndex) {
    list.replaceChildren();
    const loading = document.createElement("li");
    loading.className = "search-status";
    loading.textContent = "加载索引中…";
    list.appendChild(loading);
  }
  input.dispatchEvent(new Event("input"));
}

function bindTriggers(): void {
  document.querySelectorAll<HTMLButtonElement>("[data-search-button]").forEach((button) => {
    if (button.dataset.searchBound === "true") return;
    button.dataset.searchBound = "true";
    button.addEventListener("click", () => openSearch());
  });
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  );
}

export function initSiteSearch(): void {
  if (initialized) return;
  initialized = true;

  document.addEventListener("astro:page-load", bindTriggers);
  document.addEventListener("astro:before-swap", () => {
    const dialog = document.getElementById("site-search") as HTMLDialogElement | null;
    if (dialog?.open) {
      lastFocusedElement = null;
      dialog.close();
    }
  });
  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      openSearch();
      return;
    }
    if (
      event.key === "/" &&
      !event.metaKey &&
      !event.ctrlKey &&
      !event.altKey &&
      !isEditableElement(event.target)
    ) {
      const openDialog = document.querySelector("dialog[open]");
      if (openDialog) return;
      event.preventDefault();
      openSearch();
    }
  });
}
