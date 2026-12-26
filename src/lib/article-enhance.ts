function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text).then(
      () => true,
      () => fallbackCopy(text),
    );
  }
  return Promise.resolve(fallbackCopy(text));
}

function fallbackCopy(text: string): boolean {
  const exec = Reflect.get(document, "execCommand") as ((commandId: string) => boolean) | undefined;
  if (typeof exec !== "function") return false;
  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  try {
    return exec.call(document, "copy");
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

function enhanceCodeBlocks(): void {
  const blocks = document.querySelectorAll<HTMLPreElement>("article pre");
  for (const pre of blocks) {
    if (pre.closest(".code-block-wrap")) continue;
    const parent = pre.parentNode;
    if (!parent) continue;

    const wrapper = document.createElement("div");
    wrapper.className = "code-block-wrap";
    parent.insertBefore(wrapper, pre);
    wrapper.appendChild(pre);

    const button = document.createElement("button");
    button.type = "button";
    button.className = "code-copy-btn";
    button.textContent = "复制";
    button.setAttribute("aria-label", "复制代码");

    let timer: number | undefined;
    button.addEventListener("click", async () => {
      const code = pre.querySelector("code")?.textContent ?? pre.textContent ?? "";
      const copied = await copyText(code);
      if (timer !== undefined) window.clearTimeout(timer);
      if (copied) {
        button.textContent = "已复制";
        button.dataset.copied = "true";
        button.setAttribute("aria-label", "已复制代码");
      } else {
        button.textContent = "复制失败";
        button.setAttribute("aria-label", "复制失败");
      }
      timer = window.setTimeout(() => {
        button.textContent = "复制";
        delete button.dataset.copied;
        button.setAttribute("aria-label", "复制代码");
      }, 1800);
    });

    wrapper.appendChild(button);
  }
}

let activeTrigger: HTMLElement | null = null;

function ensureLightbox(): {
  dialog: HTMLDialogElement;
  img: HTMLImageElement;
  caption: HTMLElement;
} {
  const existing = document.getElementById("image-lightbox") as HTMLDialogElement | null;
  if (existing) {
    return {
      dialog: existing,
      img: existing.querySelector<HTMLImageElement>(".lightbox-img")!,
      caption: existing.querySelector<HTMLElement>(".lightbox-caption")!,
    };
  }

  const dialog = document.createElement("dialog");
  dialog.id = "image-lightbox";
  dialog.className = "site-dialog";
  dialog.setAttribute("aria-label", "图片放大预览");

  const frame = document.createElement("figure");
  frame.className = "lightbox-frame";

  const closeButton = document.createElement("button");
  closeButton.type = "button";
  closeButton.className = "lightbox-close";
  closeButton.textContent = "关闭";
  closeButton.setAttribute("aria-label", "关闭大图预览");

  const img = document.createElement("img");
  img.className = "lightbox-img";
  img.alt = "";

  const caption = document.createElement("figcaption");
  caption.className = "lightbox-caption";

  frame.append(closeButton, img, caption);
  dialog.appendChild(frame);
  document.body.appendChild(dialog);

  closeButton.addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener("close", () => {
    activeTrigger?.focus();
    activeTrigger = null;
  });

  return { dialog, img, caption };
}

function enhanceArticleImages(): void {
  const images = document.querySelectorAll<HTMLImageElement>("article img");
  for (const img of images) {
    if (img.closest("a, button, dialog, .lightbox-trigger")) continue;
    const parent = img.parentNode;
    if (!parent) continue;

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "lightbox-trigger";
    const alt = img.alt.trim();
    trigger.setAttribute("aria-label", alt ? `放大查看：${alt}` : "放大查看图片");

    parent.insertBefore(trigger, img);
    trigger.appendChild(img);

    trigger.addEventListener("click", () => {
      const { dialog, img: previewImg, caption } = ensureLightbox();
      const src = img.currentSrc || img.src;
      if (!src) return;
      activeTrigger = trigger;
      previewImg.src = src;
      previewImg.alt = alt;
      if (alt) {
        caption.textContent = alt;
        caption.hidden = false;
      } else {
        caption.textContent = "";
        caption.hidden = true;
      }
      if (!dialog.open) dialog.showModal();
    });
  }
}

let tocCleanup: (() => void) | null = null;

function initStickyToc(): void {
  tocCleanup?.();
  tocCleanup = null;

  const links = [...document.querySelectorAll<HTMLAnchorElement>(".toc-sidebar [data-toc-link]")];
  if (links.length === 0) return;

  const entries = links
    .map((link) => {
      const id = link.dataset.tocLink ?? "";
      const heading = id ? document.getElementById(id) : null;
      return heading ? { link, heading } : null;
    })
    .filter((item): item is { link: HTMLAnchorElement; heading: HTMLElement } => Boolean(item));

  if (entries.length === 0) return;

  let frameId = 0;
  const updateActive = () => {
    frameId = 0;
    let activeIndex = 0;
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].heading.getBoundingClientRect().top <= 130) {
        activeIndex = i;
      } else {
        break;
      }
    }
    entries.forEach(({ link }, index) => {
      const isActive = index === activeIndex;
      link.dataset.active = String(isActive);
      if (isActive) link.setAttribute("aria-current", "location");
      else link.removeAttribute("aria-current");
    });
  };

  const scheduleUpdate = () => {
    if (frameId === 0) {
      frameId = window.requestAnimationFrame(updateActive);
    }
  };

  window.addEventListener("scroll", scheduleUpdate, { passive: true });
  window.addEventListener("resize", scheduleUpdate, { passive: true });
  updateActive();

  tocCleanup = () => {
    window.removeEventListener("scroll", scheduleUpdate);
    window.removeEventListener("resize", scheduleUpdate);
    if (frameId !== 0) window.cancelAnimationFrame(frameId);
  };
}

export function initArticleEnhancements(): void {
  const run = () => {
    enhanceCodeBlocks();
    enhanceArticleImages();
    initStickyToc();
  };
  document.addEventListener("astro:page-load", run);
  document.addEventListener("astro:before-swap", () => {
    tocCleanup?.();
    tocCleanup = null;
    const dialog = document.getElementById("image-lightbox") as HTMLDialogElement | null;
    if (dialog?.open) {
      activeTrigger = null;
      dialog.close();
    }
  });
}
