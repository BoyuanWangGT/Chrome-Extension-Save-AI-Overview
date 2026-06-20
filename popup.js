const saveBtn = document.getElementById('saveBtn');
const statusEl = document.getElementById('status');
const listEl = document.getElementById('list');
const countEl = document.getElementById('count');
const clearBtn = document.getElementById('clearBtn');
const pdfBtn = document.getElementById('pdfBtn');
const emptyEl = document.getElementById('empty');
const searchInput = document.getElementById('searchInput');

var searchTerm = '';
var currentSearches = [];

function setStatus(msg, type) {
    statusEl.textContent = msg;
    statusEl.className = type || '';
}

async function loadSaved() {
    const { searches = [] } = await chrome.storage.local.get('searches');
    currentSearches = searches;
    render(searches);
}

function render(searches) {
    listEl.innerHTML = '';
    var filtered = searchTerm
        ? searches.filter(function(s) {
            return (s.query || '').toLowerCase().includes(searchTerm) ||
                   (s.aiSummary || '').toLowerCase().includes(searchTerm);
          })
        : searches;

    if (searches.length === 0) {
        emptyEl.style.display = 'block';
        countEl.textContent = '';
        clearBtn.style.display = 'none';
        pdfBtn.style.display = 'none';
        return;
    }
    emptyEl.style.display = filtered.length === 0 ? 'block' : 'none';
    if (filtered.length === 0) {
        emptyEl.textContent = 'No matches found.';
        countEl.textContent = '';
        clearBtn.style.display = 'none';
        pdfBtn.style.display = 'none';
        return;
    }
    countEl.textContent = searchTerm
        ? filtered.length + ' of ' + searches.length + ' saved'
        : searches.length + ' saved';
    clearBtn.style.display = 'inline';
    pdfBtn.style.display = 'inline';

    var reversed = filtered.slice().reverse();
    reversed.forEach(function(s, reversedIdx) {
        var realIdx = searches.indexOf(s);
        var item = document.createElement('div');
        item.className = 'item';

        var date = new Date(s.savedAt).toLocaleString();
        var hasLinks = s.links && s.links.length > 0;
        var hasSummary = s.aiSummary && s.aiSummary.trim().length > 0;

        var linksHtml = '';
        if (hasLinks) {
            var LINKS_PREVIEW = 3;
            var makeLink = function(l) {
                return '<a href="' + escHtml(l.url) + '" target="_blank" rel="noopener noreferrer">' + escHtml(l.text || l.url) + '</a>';
            };
            var visibleLinks = s.links.slice(0, LINKS_PREVIEW).map(makeLink).join('');
            var hiddenLinks = s.links.length > LINKS_PREVIEW
                ? s.links.slice(LINKS_PREVIEW).map(makeLink).join('')
                : '';
            linksHtml = '<div class="item-links">'
                + visibleLinks
                + (hiddenLinks
                    ? '<div class="links-extra" id="links-extra-' + realIdx + '" style="display:none">' + hiddenLinks + '</div>'
                      + '<button class="links-toggle-btn" data-idx="' + realIdx + '">Show all (' + s.links.length + ')</button>'
                    : '')
                + '</div>';
        }

        var summaryHtml = hasSummary
            ? '<div class="item-summary" id="summary-' + realIdx + '">' + markdownToHtml(s.aiSummary) + '</div>'
              + '<button class="expand-btn" data-idx="' + realIdx + '">Show more</button>'
            : '<div class="no-summary">No AI overview found</div>';

        item.innerHTML = '<button class="delete-btn" data-idx="' + realIdx + '" title="Delete">&times;</button>'
            + '<div class="item-query">' + escHtml(s.query || '(no query)') + '</div>'
            + summaryHtml
            + linksHtml
            + '<div class="item-meta">' + date + '</div>';

        listEl.appendChild(item);
    });

    listEl.querySelectorAll('.expand-btn').forEach(function(btn) {
        var idx = btn.dataset.idx;
        var summaryEl = document.getElementById('summary-' + idx);
        btn.addEventListener('click', function() {
            var expanded = summaryEl.classList.toggle('expanded');
            btn.textContent = expanded ? 'Show less' : 'Show more';
        });
    });

    listEl.querySelectorAll('.links-toggle-btn').forEach(function(btn) {
        var extra = document.getElementById('links-extra-' + btn.dataset.idx);
        btn.addEventListener('click', function() {
            var open = extra.style.display === 'none';
            extra.style.display = open ? '' : 'none';
            btn.textContent = open ? 'Show less' : 'Show all (' + (extra.children.length + 3) + ')';
        });
    });

    listEl.querySelectorAll('.delete-btn').forEach(function(btn) {
        btn.addEventListener('click', async function() {
            var result = await chrome.storage.local.get('searches');
            var list = result.searches || [];
            list.splice(parseInt(btn.dataset.idx), 1);
            await chrome.storage.local.set({ searches: list });
            currentSearches = list;
            render(list);
        });
    });
}

function escHtml(str) {
    return String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function markdownToHtml(text) {
    var lines = String(text).split('\n');
    var html = '';
    var inUl = false;
    var tableBuffer = [];
    var inCode = false;
    var codeLines = [];

    function flushCode() {
        html += '<pre class="md-code"><code>'
              + escHtml(codeLines.join('\n'))
              + '</code></pre>';
        codeLines = []; inCode = false;
    }

    function flushTable() {
        if (tableBuffer.length === 0) return;
        var hasSep = tableBuffer.length >= 2 && /^\|[\s\-|:]+\|$/.test(tableBuffer[1]);
        var bodyStart = hasSep ? 2 : 0;
        html += '<table class="md-table">';
        if (hasSep) {
            html += '<thead><tr>';
            tableBuffer[0].split('|').slice(1, -1).forEach(function(cell) {
                html += '<th>' + inlineMarkdown(cell.trim()) + '</th>';
            });
            html += '</tr></thead>';
        }
        html += '<tbody>';
        for (var i = bodyStart; i < tableBuffer.length; i++) {
            html += '<tr>';
            tableBuffer[i].split('|').slice(1, -1).forEach(function(cell) {
                html += '<td>' + inlineMarkdown(cell.trim()) + '</td>';
            });
            html += '</tr>';
        }
        html += '</tbody></table>';
        tableBuffer = [];
    }

    lines.forEach(function(line) {
        var trimmed = line.trim();

        if (trimmed.startsWith('```')) {
            if (!inCode) {
                if (inUl) { html += '</ul>'; inUl = false; }
                if (tableBuffer.length > 0) flushTable();
                inCode = true;
            } else {
                flushCode();
            }
            return;
        }
        if (inCode) { codeLines.push(line); return; }

        var isTableRow = trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.length > 1;
        if (isTableRow) {
            if (inUl) { html += '</ul>'; inUl = false; }
            tableBuffer.push(trimmed);
        } else {
            if (tableBuffer.length > 0) flushTable();
            if (trimmed.startsWith('• ')) {
                if (!inUl) { html += '<ul>'; inUl = true; }
                html += '<li>' + inlineMarkdown(trimmed.slice(2)) + '</li>';
            } else {
                if (inUl) { html += '</ul>'; inUl = false; }
                if (trimmed === '') {
                    html += '<br>';
                } else {
                    html += '<p>' + inlineMarkdown(trimmed) + '</p>';
                }
            }
        }
    });
    if (inCode) flushCode();
    if (tableBuffer.length > 0) flushTable();
    if (inUl) html += '</ul>';
    return html;
}

function inlineMarkdown(str) {
    // Escape HTML first, then convert markdown tokens back to tags
    str = escHtml(str);
    str = str.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    str = str.replace(/\*(.+?)\*/g, '<em>$1</em>');
    return str;
}

saveBtn.addEventListener('click', async function() {
    saveBtn.disabled = true;
    setStatus('Scraping page...', '');

    try {
        var tabs = await chrome.tabs.query({ active: true, currentWindow: true });
        var tab = tabs[0];

        if (!tab || !tab.url || tab.url.indexOf('google.com/search') === -1) {
            setStatus('Not on a Google search page.', 'error');
            saveBtn.disabled = false;
            return;
        }

        chrome.tabs.sendMessage(tab.id, { type: 'scrape' }, async function(response) {
            if (chrome.runtime.lastError || !response) {
                setStatus('Could not read page. Reload the Google tab and try again.', 'error');
                saveBtn.disabled = false;
                return;
            }

            if (!response.query) {
                setStatus('No search query found.', 'error');
                saveBtn.disabled = false;
                return;
            }

            var result = await chrome.storage.local.get('searches');
            var list = result.searches || [];
            list.push(response);
            await chrome.storage.local.set({ searches: list });
            currentSearches = list;

            setStatus('Saved: ' + response.query, 'success');
            render(list);
            saveBtn.disabled = false;
        });
    } catch (e) {
        setStatus('Error: ' + e.message, 'error');
        saveBtn.disabled = false;
    }
});

var clearPending = false;
clearBtn.addEventListener('click', async function() {
    if (!clearPending) {
        clearPending = true;
        clearBtn.textContent = 'Sure? Click again';
        setTimeout(function() {
            clearPending = false;
            clearBtn.textContent = 'Clear all';
        }, 3000);
        return;
    }
    clearPending = false;
    clearBtn.textContent = 'Clear all';
    await chrome.storage.local.set({ searches: [] });
    currentSearches = [];
    render([]);
    setStatus('', '');
});

searchInput.addEventListener('input', function() {
    searchTerm = searchInput.value.toLowerCase();
    render(currentSearches);
});

function parseSegments(text) {
    var segs = [], last = 0, m;
    // Match **bold** before *italic* so double-asterisk wins
    var re = /\*\*(.+?)\*\*|\*(.+?)\*/g;
    while ((m = re.exec(String(text))) !== null) {
        if (m.index > last) segs.push({ text: text.slice(last, m.index), style: 'normal' });
        segs.push({ text: m[1] !== undefined ? m[1] : m[2], style: m[1] !== undefined ? 'bold' : 'italic' });
        last = re.lastIndex;
    }
    if (last < text.length) segs.push({ text: text.slice(last), style: 'normal' });
    return segs;
}

function generatePDF() {
    if (!currentSearches || currentSearches.length === 0) return;
    var jsPDF = window.jspdf.jsPDF;
    var doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    doc.setProperties({ title: 'Google AI Overviews' });

    var PAGE_W = 210, MARGIN = 15, USABLE_W = 180, TOP = 15, SAFE_BOTTOM = 282;
    var y = TOP;

    function checkBreak(h) { if (y + h > SAFE_BOTTOM) { doc.addPage(); y = TOP; } }

    function writeLine(text, size, bold) {
        doc.setFontSize(size); doc.setFont('helvetica', bold ? 'bold' : 'normal');
        var lh = size * 0.3528 * 1.4;
        checkBreak(lh); doc.text(String(text), MARGIN, y); y += lh;
    }

    // Renders [{text, bold}] segments with word-wrap and mixed bold/normal fonts.
    // startX = x for the first line; wrapX = x for continuation lines (enables bullet indent).
    function renderSegmentsWrapped(segs, fontSize, startX, wrapX) {
        var lh = fontSize * 0.3528 * 1.4;
        var cx = startX;
        var lineRight = MARGIN + USABLE_W;
        var tokens = [];
        segs.forEach(function(seg) {
            seg.text.split(/(\s+)/).forEach(function(p) {
                if (p) tokens.push({ text: p, style: seg.style, isSpace: /^\s+$/.test(p) });
            });
        });
        var lineTokens = [], lineW = 0;
        function tw(tok) {
            doc.setFontSize(fontSize);
            doc.setFont('helvetica', tok.style || 'normal');
            return doc.getTextWidth(tok.text);
        }
        function flushLine(isLast) {
            while (lineTokens.length && lineTokens[0].isSpace) lineTokens.shift();
            while (lineTokens.length && lineTokens[lineTokens.length - 1].isSpace) lineTokens.pop();
            if (!lineTokens.length) { if (!isLast) { checkBreak(lh); y += lh; cx = wrapX; } return; }
            checkBreak(lh);
            var rx = cx;
            lineTokens.forEach(function(tok) {
                doc.setFontSize(fontSize);
                doc.setFont('helvetica', tok.style || 'normal');
                doc.text(tok.text, rx, y);
                rx += doc.getTextWidth(tok.text);
            });
            y += lh; lineTokens = []; lineW = 0; cx = wrapX;
        }
        tokens.forEach(function(tok) {
            var w = tw(tok);
            if (!tok.isSpace && cx + lineW + w > lineRight && lineTokens.length) flushLine(false);
            lineTokens.push(tok); lineW += w;
        });
        flushLine(true);
    }

    // Renders stored markdown (bold, bullets, tables) line-by-line into the PDF.
    function renderMarkdown(text, fontSize) {
        var lh = fontSize * 0.3528 * 1.4;
        var inCode = false;
        String(text).split('\n').forEach(function(line) {
            var t = line.trim();
            if (t.startsWith('```')) { inCode = !inCode; return; }
            if (inCode) return;
            if (t === '') { y += lh * 0.4; return; }
            if (/^\|[\s\-|:]+\|$/.test(t)) return; // table separator
            if (t.startsWith('|') && t.endsWith('|')) {
                t = t.slice(1, -1).split('|').map(function(c) { return c.trim(); }).join('  ');
            }
            if (t.startsWith('• ')) {
                doc.setFontSize(fontSize); doc.setFont('helvetica', 'normal');
                checkBreak(lh);
                doc.text('• ', MARGIN, y);
                var bw = doc.getTextWidth('• ');
                renderSegmentsWrapped(parseSegments(t.slice(2)), fontSize, MARGIN + bw, MARGIN + bw);
            } else {
                renderSegmentsWrapped(parseSegments(t), fontSize, MARGIN, MARGIN);
            }
        });
    }

    currentSearches.forEach(function(entry, i) {
        if (i > 0) {
            y += 6; checkBreak(2);
            doc.setDrawColor(200, 200, 200);
            doc.line(MARGIN, y, PAGE_W - MARGIN, y); y += 4;
        }
        writeLine(entry.query || '(no query)', 13, true); y += 1;
        doc.setTextColor(120, 120, 120);
        writeLine('Saved: ' + new Date(entry.savedAt).toLocaleString(), 9, false);
        doc.setTextColor(0, 0, 0); y += 2;
        if (entry.aiSummary && entry.aiSummary.trim()) {
            renderMarkdown(entry.aiSummary, 10);
        } else {
            writeLine('No AI overview captured.', 10, false);
        }
        y += 3;
        if (entry.links && entry.links.length > 0) {
            writeLine('Sources:', 9, true);
            doc.setTextColor(26, 115, 232);
            var lh9 = 9 * 0.3528 * 1.4;
            entry.links.forEach(function(link, j) {
                var label = (j + 1) + '. ' + (link.text || link.url);
                if (label.length > 90) label = label.slice(0, 87) + '...';
                checkBreak(lh9);
                doc.setFontSize(9); doc.setFont('helvetica', 'normal');
                doc.textWithLink(label, MARGIN, y, { url: link.url });
                y += lh9;
            });
            doc.setTextColor(0, 0, 0);
        }
    });

    doc.save('google-ai-overviews.pdf');
}

pdfBtn.addEventListener('click', generatePDF);

loadSaved();
