chrome.runtime.onMessage.addListener(function(msg, sender, sendResponse) {
    if (msg.type === 'scrape') {
        expandThenScrape().then(sendResponse);
    }
    return true;
});

function expandThenScrape() {
    return new Promise(function(resolve) {
        var btn = findShowMoreButton();
        if (btn) {
            btn.click();
            // Give the DOM time to render the expanded content
            setTimeout(function() { resolve(scrapeSearch()); }, 700);
        } else {
            resolve(scrapeSearch());
        }
    });
}

function findShowMoreButton() {
    // Google renders this as a <div role="button"> not a <button>
    // Most reliable: aria-label or jsname on the expand div
    var el = document.querySelector('[aria-label="Show more AI Overview"]');
    if (el) return el;

    el = document.querySelector('[jsname="rPRdsc"]');
    if (el) return el;

    // Fallback: any role="button" or <button> whose text is "show more"
    var candidates = document.querySelectorAll('[role="button"], button');
    for (var i = 0; i < candidates.length; i++) {
        if (candidates[i].textContent.trim().toLowerCase() === 'show more') return candidates[i];
    }
    return null;
}

function scrapeSearch() {
    var query = new URLSearchParams(window.location.search).get('q') || '';
    var aiSummary = '';
    var links = [];

    var aiContainer = findAIOverviewContainer();

    if (aiContainer) {
        // Prefer main-col (just the AI text), fall back to full container
        var mainCol = document.querySelector('[data-container-id="main-col"]');
        aiSummary = extractSummaryText(mainCol || aiContainer);
        links = extractSourceLinks();
    }

    return { query: query, aiSummary: aiSummary, links: links, savedAt: new Date().toISOString() };
}

function extractSourceLinks() {
    var seen = new Set();
    var links = [];

    function addLink(url, label) {
        if (!url || !url.startsWith('http') || url.indexOf('google.com') !== -1) return;
        // Strip tracking ping params — use the clean href
        try { url = new URL(url).href; } catch(e) { return; }
        if (seen.has(url)) return;
        seen.add(url);
        label = (label || '').replace(/\.\s*Opens in new tab\.?/i, '')
                              .replace(/\s*\(\+\d+\)\s*-?\s*View related links/i, '')
                              .trim();
        try { if (!label) label = new URL(url).hostname; } catch(e) {}
        links.push({ text: label, url: url });
    }

    // Primary: source cards in the rhs-col panel (the right-side source articles panel)
    // These are <a class="NDNGvf"> with an aria-label containing the article title
    var rhsLinks = document.querySelectorAll('[data-container-id="rhs-col"] a.NDNGvf[href]');
    rhsLinks.forEach(function(a) {
        addLink(a.href, a.getAttribute('aria-label'));
    });

    // Fallback: inline citation anchors inside the AI overview content
    if (links.length === 0) {
        var inlineLinks = document.querySelectorAll(
            '[data-container-id="model-response-placeholder"] a.muU3oe[href],' +
            '[data-container-id="model-response-placeholder"] a[href]'
        );
        inlineLinks.forEach(function(a) {
            addLink(a.href, a.getAttribute('aria-label') || a.textContent);
        });
    }

    return links;
}

function findAIOverviewContainer() {
    // "model-response-placeholder" is Google's container for the AI overview content
    var el = document.querySelector('[data-container-id="model-response-placeholder"]');
    if (el && textLen(el) >= 100) return el;

    // Secondary: the outer AI overview wiz component
    el = document.querySelector('[data-host-wiz-contract-name="gws_wizbind"]');
    if (el && textLen(el) >= 100) return el;

    // Tertiary: jscontroller used by the AI overview card
    el = document.querySelector('[jscontroller="qwbW4b"]');
    if (el && textLen(el) >= 100) return el;

    // Last resort: find the "AI overview" heading and walk up to a sized container
    var headingEl = findHeadingWithText('ai overview');
    if (!headingEl) return null;

    var node = headingEl.parentElement;
    while (node && node !== document.body) {
        var l = textLen(node);
        if (l >= 300 && l <= 8000) return node;
        if (l > 8000) break;
        node = node.parentElement;
    }
    return null;
}

function findHeadingWithText(text) {
    var headings = document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"]');
    for (var i = 0; i < headings.length; i++) {
        if (headings[i].textContent.trim().toLowerCase() === text) return headings[i];
    }
    var elements = document.querySelectorAll('span,div');
    for (var j = 0; j < elements.length; j++) {
        var el = elements[j];
        if (el.children.length <= 1 && el.textContent.trim().toLowerCase() === text) return el;
    }
    return null;
}

function textLen(el) {
    return (el.innerText || el.textContent || '').trim().length;
}

function extractSummaryText(container) {
    var clone = container.cloneNode(true);

    clone.querySelectorAll('*').forEach(function(el) {
        if (el.children.length === 0 && el.textContent.trim().toLowerCase() === 'ai overview') {
            if (el.parentElement) el.parentElement.removeChild(el);
        }
    });

    clone.querySelectorAll('[style*="display:none"], [style*="display: none"]').forEach(function(el) {
        if (el.parentElement) el.parentElement.removeChild(el);
    });

    // Remove inline source-card carousels (article cards embedded in AI text, not AI content)
    clone.querySelectorAll('[jscontroller="Ap1cGe"]').forEach(function(el) {
        if (el.parentElement) el.parentElement.removeChild(el);
    });

    // Replace Google's XPM math containers with clean readable text.
    // Each [data-xpm-copy-root] is either:
    //   - a block formula div: has a <math> element with clean Unicode inside
    //   - an inline formula span: has data-xpm-latex attribute with LaTeX source
    // Process outer containers first; clone.contains() guards against re-processing
    // already-detached nested elements.
    clone.querySelectorAll('[data-xpm-copy-root]').forEach(function(el) {
        if (!clone.contains(el)) return;
        var text = '';
        var math = el.querySelector('math');
        if (math) {
            var mc = math.cloneNode(true);
            mc.querySelectorAll('annotation').forEach(function(a) {
                if (a.parentElement) a.parentElement.removeChild(a);
            });
            text = mc.textContent.trim();
        } else {
            text = latexToText(el.getAttribute('data-xpm-latex') || '');
        }
        if (text && el.parentElement) {
            el.parentElement.replaceChild(document.createTextNode(text), el);
        }
    });

    // Handle code blocks: find <pre> elements, extract language from nearby label,
    // replace the whole code block container with a markdown fence text node.
    clone.querySelectorAll('pre').forEach(function(pre) {
        if (!clone.contains(pre)) return;
        var code = pre.textContent;
        var lang = '';
        var toReplace = pre;
        var node = pre.parentElement;
        for (var i = 0; i < 4 && node && node !== clone; i++) {
            var langEl = node.querySelector('.vVRw1d');
            if (langEl) { lang = langEl.textContent.trim(); toReplace = node; break; }
            node = node.parentElement;
        }
        if (toReplace.parentElement) {
            var fence = '\n```' + lang + '\n' + code.trim() + '\n```\n';
            toReplace.parentElement.replaceChild(document.createTextNode(fence), toReplace);
        }
    });

    // Remove remaining aria-hidden elements (SVG glyphs, transparent placeholder imgs)
    clone.querySelectorAll('[aria-hidden="true"]').forEach(function(el) {
        if (el.parentElement) el.parentElement.removeChild(el);
    });

    return htmlToMarkdown(clone).replace(/\n{3,}/g, '\n\n').trim();
}

function latexToText(latex) {
    return latex
        .replace(/\\pi\b/g, 'π').replace(/\\mu\b/g, 'μ').replace(/\\sigma\b/g, 'σ')
        .replace(/\\alpha\b/g, 'α').replace(/\\beta\b/g, 'β').replace(/\\theta\b/g, 'θ')
        .replace(/\\gamma\b/g, 'γ').replace(/\\delta\b/g, 'δ').replace(/\\epsilon\b/g, 'ε')
        .replace(/\\lambda\b/g, 'λ').replace(/\\omega\b/g, 'ω').replace(/\\tau\b/g, 'τ')
        .replace(/\\rho\b/g, 'ρ').replace(/\\eta\b/g, 'η').replace(/\\phi\b/g, 'φ')
        .replace(/\\infty\b/g, '∞').replace(/\\sum\b/g, 'Σ').replace(/\\int\b/g, '∫')
        .replace(/_{([^}]+)}/g, '_{$1}').replace(/\^{([^}]+)}/g, '^{$1}')
        .replace(/\\[a-zA-Z]+\s*/g, '').trim();
}

function htmlToMarkdown(node) {
    if (node.nodeType === Node.TEXT_NODE) {
        return node.textContent;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';

    var tag = node.tagName.toLowerCase();

    // Skip non-content and media tags
    if (tag === 'svg' || tag === 'math' || tag === 'img' ||
        tag === 'button' || tag === 'link' || tag === 'script' || tag === 'style') return '';

    // Skip citation badges: <sup> or leaf span/div containing only "+N" or a digit
    if (tag === 'sup') return '';
    if ((tag === 'span' || tag === 'div') && node.children.length === 0) {
        var t = node.textContent.trim();
        if (/^\+?\d{1,3}$/.test(t)) return '';
    }

    // Handle table rows before computing inner — needs direct child access
    if (tag === 'tr') return htmlTableRow(node);

    // Fallback for <pre> blocks not caught in preprocessing
    if (tag === 'pre') return '\n```\n' + node.textContent.trim() + '\n```\n';
    if (tag === 'code' && node.closest && node.closest('pre')) return node.textContent;

    var inner = Array.from(node.childNodes).map(htmlToMarkdown).join('');

    if (tag === 'strong' || tag === 'b') return '**' + inner.trim() + '**';
    if (tag === 'em' || tag === 'i') return '*' + inner.trim() + '*';
    if (/^h[1-6]$/.test(tag) || node.getAttribute('role') === 'heading') {
        return '\n**' + inner.trim().replace(/\n/g, ' ') + '**\n';
    }
    if (tag === 'li') return '• ' + inner.trim() + '\n';
    if (tag === 'br') return '\n';
    if (tag === 'table') return '\n' + inner + '\n';
    if (tag === 'tbody' || tag === 'thead' || tag === 'tfoot') return inner;
    if (tag === 'th' || tag === 'td') return inner;
    if (tag === 'p' || tag === 'section' || tag === 'article') {
        return '\n' + inner + '\n';
    }
    if (tag === 'div') {
        if (node.textContent.trim().length <= 3) return inner;
        return '\n' + inner + '\n';
    }
    return inner;
}

function htmlTableRow(trNode) {
    var cells = Array.from(trNode.children).filter(function(c) {
        var t = c.tagName.toLowerCase();
        return t === 'th' || t === 'td';
    });
    var isHeader = cells.some(function(c) { return c.tagName.toLowerCase() === 'th'; });
    var row = cells.map(function(c) {
        var content = Array.from(c.childNodes).map(htmlToMarkdown).join('').trim().replace(/\n+/g, ' ');
        return '| ' + content + ' ';
    }).join('') + '|\n';
    if (isHeader) {
        var sep = cells.map(function() { return '|---'; }).join('') + '|\n';
        return row + sep;
    }
    return row;
}
