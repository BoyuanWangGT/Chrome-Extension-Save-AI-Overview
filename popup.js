const saveBtn = document.getElementById('saveBtn');
const statusEl = document.getElementById('status');
const listEl = document.getElementById('list');
const countEl = document.getElementById('count');
const clearBtn = document.getElementById('clearBtn');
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
        return;
    }
    emptyEl.style.display = filtered.length === 0 ? 'block' : 'none';
    if (filtered.length === 0) {
        emptyEl.textContent = 'No matches found.';
        countEl.textContent = '';
        clearBtn.style.display = 'none';
        return;
    }
    countEl.textContent = searchTerm
        ? filtered.length + ' of ' + searches.length + ' saved'
        : searches.length + ' saved';
    clearBtn.style.display = 'inline';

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

loadSaved();
