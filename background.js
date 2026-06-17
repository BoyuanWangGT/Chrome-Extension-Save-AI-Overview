chrome.runtime.onInstalled.addListener((details) => {
    if (details.reason === 'install') {
        chrome.tabs.create ({
            url: "https://coffeebrie.github.io/save-google-ai-overview/pin"
        });
    }
});