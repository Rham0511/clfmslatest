(() => {
  const root = document.getElementById('public-report-chat-root');
  if (!root) return;

  const toggle = document.getElementById('public-report-chat-toggle');
  const panel = document.getElementById('public-report-chat-panel');
  const closeButton = document.getElementById('public-report-chat-close');
  const newConversationButton = document.getElementById('public-report-chat-new');
  const historyToggle = document.getElementById('public-report-chat-history-toggle');
  const historyPanel = document.getElementById('public-report-chat-history');
  const historyList = document.getElementById('public-report-chat-history-list');
  const historyEmpty = document.getElementById('public-report-chat-history-empty');
  const suggestions = document.getElementById('public-report-chat-suggestions');
  const messagesElement = document.getElementById('public-report-chat-messages');
  const form = document.getElementById('public-report-chat-form');
  const input = document.getElementById('public-report-chat-input');
  const statusElement = document.getElementById('public-report-chat-status');
  const review = document.getElementById('public-report-chat-review');
  const detectedCategory = document.getElementById('public-report-chat-detected-category');
  const equipmentLabel = document.getElementById('public-report-chat-equipment-label');
  const reviewId = document.getElementById('public-report-chat-equipment-id');
  const reviewLocation = document.getElementById('public-report-chat-location');
  const reviewDescription = document.getElementById('public-report-chat-description');
  const signInButton = document.getElementById('public-report-chat-sign-in');
  const registerButton = document.getElementById('public-report-chat-register');
  const sendButton = form.querySelector('button[type="submit"]');

  const categories = {
    equipment: 'Equipment issue',
    pc_station: 'PC station issue',
    laboratory_facility: 'Laboratory / facility issue'
  };
  const historyStorageKey = 'comlab-public-chat-history';
  const maxSavedConversations = 30;
  const welcomeMessage = 'Hi! Ask me about ComLab or describe an issue. I’ll help gather the details.';
  const stripPublicPageCitation = (content) => content
    .replace(/\s*\((?:ComLab public landing page|Registration page|Login page|ComLab site footer|Privacy Policy|Terms of Service)\s*[—–-]\s*\/[^)]*\)/gi, '')
    .trim();
  let selectedCategory = '';
  let threads = readHistory();
  let currentThread = createConversation();
  let conversation = [];
  let busy = false;
  const visualViewport = window.visualViewport;
  const initialViewportHeight = window.innerHeight;

  const syncKeyboardViewport = () => {
    if (!visualViewport || window.innerWidth > 640) return;
    const keyboardOpen = visualViewport.height < Math.min(window.innerHeight, initialViewportHeight) - 120;
    root.classList.toggle('is-keyboard-open', keyboardOpen);
    if (keyboardOpen) {
      root.style.setProperty('--public-report-chat-viewport-top', `${Math.max(0, visualViewport.offsetTop)}px`);
      root.style.setProperty('--public-report-chat-viewport-height', `${visualViewport.height}px`);
    } else {
      root.style.removeProperty('--public-report-chat-viewport-top');
      root.style.removeProperty('--public-report-chat-viewport-height');
    }
  };

  const resizeComposer = () => {
    input.style.height = 'auto';
    const maxHeight = Number.parseFloat(window.getComputedStyle(input).maxHeight);
    const contentHeight = input.scrollHeight;
    const height = Math.min(contentHeight, Number.isFinite(maxHeight) ? maxHeight : contentHeight);
    input.style.height = `${height}px`;
    input.style.overflowY = contentHeight > height ? 'auto' : 'hidden';
  };

  const showStatus = (message) => {
    statusElement.textContent = message;
    statusElement.hidden = !message;
  };

  function readHistory() {
    try {
      const saved = JSON.parse(localStorage.getItem(historyStorageKey) || '[]');
      if (!Array.isArray(saved)) throw new Error('Saved conversations have an invalid format.');
      return saved.filter((thread) =>
        thread &&
        typeof thread.id === 'string' &&
        Array.isArray(thread.messages) &&
        thread.messages.length > 0 &&
        thread.messages.length <= 12 &&
        thread.messages.every((message, index) =>
          message &&
          ['user', 'assistant'].includes(message.role) &&
          typeof message.content === 'string' &&
          message.content.length > 0 &&
          message.content.length <= 1200 &&
          (index === 0 ? message.role === 'user' : message.role !== thread.messages[index - 1].role)
        )
      ).slice(0, maxSavedConversations).map((thread) => ({
        ...thread,
        messages: thread.messages.map((message) => message.role === 'assistant'
          ? { ...message, content: stripPublicPageCitation(message.content) }
          : message)
      }));
    } catch (error) {
      console.warn('Unable to load saved chatbot conversations.', error);
      showStatus('Could not load saved conversations on this device.');
      return [];
    }
  }

  function createConversation() {
    return {
      id: globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`,
      title: 'New conversation',
      updatedAt: Date.now(),
      messages: [],
      intent: 'help',
      category: '',
      draft: null
    };
  }

  const saveHistory = () => {
    if (!currentThread.messages.length) return;
    const firstUserMessage = currentThread.messages.find((message) => message.role === 'user');
    currentThread.title = firstUserMessage?.content.trim().slice(0, 52) || 'New conversation';
    currentThread.updatedAt = Date.now();
    threads = [
      currentThread,
      ...threads.filter((thread) => thread.id !== currentThread.id)
    ].slice(0, maxSavedConversations);
    try {
      localStorage.setItem(historyStorageKey, JSON.stringify(threads));
      showStatus('');
    } catch (error) {
      console.warn('Unable to save chatbot conversation history.', error);
      showStatus('Could not save this conversation on your device.');
    }
  };

  const addMessage = (text, sender = 'assistant', error = false) => {
    const message = document.createElement('p');
    message.className = 'public-report-chat-message';
    message.dataset.sender = sender;
    if (error) message.dataset.error = 'true';
    message.textContent = text;
    messagesElement.append(message);
    messagesElement.scrollTop = messagesElement.scrollHeight;
    return message;
  };

  const renderConversation = () => {
    messagesElement.replaceChildren();
    if (!conversation.length) {
      addMessage(welcomeMessage);
    } else {
      conversation.forEach((message) => addMessage(message.content, message.role));
    }
    suggestions.hidden = conversation.length > 0;
    messagesElement.append(suggestions);
    selectedCategory = currentThread.category || '';
    if (selectedCategory) equipmentLabel.textContent = getAssetLabel(selectedCategory);
    updateReview(currentThread.draft);
    input.placeholder = currentThread.intent === 'report' ? 'Add issue details…' : 'Type a message…';
  };

  const renderHistory = () => {
    historyList.replaceChildren();
    const orderedThreads = [...threads].sort((a, b) => b.updatedAt - a.updatedAt);
    historyEmpty.hidden = orderedThreads.length > 0;
    orderedThreads.forEach((thread) => {
      const item = document.createElement('button');
      item.className = 'public-report-chat-history-item';
      item.type = 'button';
      item.dataset.threadId = thread.id;
      item.setAttribute('aria-current', String(thread.id === currentThread.id));
      const title = document.createElement('span');
      title.textContent = thread.title || 'Conversation';
      const date = document.createElement('small');
      date.textContent = new Date(thread.updatedAt).toLocaleString();
      item.append(title, date);
      historyList.append(item);
    });
  };

  const setHistoryView = (visible) => {
    panel.classList.toggle('is-history-view', visible);
    historyPanel.hidden = !visible;
    historyToggle.setAttribute('aria-expanded', String(visible));
    historyToggle.setAttribute('aria-label', visible ? 'Back to conversation' : 'Conversation history');
    historyToggle.title = visible ? 'Back to conversation' : 'Conversation history';
    if (visible) renderHistory();
  };

  const updateReview = (nextDraft) => {
    const ready = Boolean(nextDraft?.readyForReview && categories[nextDraft.category]);
    review.hidden = !ready;
    if (!ready) {
      reviewId.value = '';
      reviewLocation.value = '';
      reviewDescription.value = '';
      return;
    }
    detectedCategory.textContent = categories[nextDraft.category];
    reviewId.value = nextDraft.equipmentId || '';
    reviewLocation.value = nextDraft.location || '';
    reviewDescription.value = nextDraft.description || '';
    review.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };

  const getAssetLabel = (category) => category === 'pc_station'
    ? 'PC station ID'
    : category === 'laboratory_facility'
      ? 'Related equipment or PC'
      : 'Equipment name or asset ID';

  toggle.addEventListener('click', () => {
    panel.hidden = !panel.hidden;
    toggle.setAttribute('aria-expanded', String(!panel.hidden));
    if (!panel.hidden) {
      input.focus({ preventScroll: true });
      requestAnimationFrame(syncKeyboardViewport);
    }
  });
  closeButton.addEventListener('click', () => {
    panel.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    toggle.focus();
  });

  newConversationButton.addEventListener('click', () => {
    if (busy) return;
    currentThread = createConversation();
    conversation = currentThread.messages;
    selectedCategory = '';
    updateReview(null);
    setHistoryView(false);
    renderConversation();
    input.value = '';
    resizeComposer();
    input.focus({ preventScroll: true });
  });

  historyToggle.addEventListener('click', () => {
    if (busy) return;
    setHistoryView(historyPanel.hidden);
  });

  historyList.addEventListener('click', (event) => {
    const item = event.target.closest('[data-thread-id]');
    if (!item || busy) return;
    const thread = threads.find((candidate) => candidate.id === item.dataset.threadId);
    if (!thread) return;
    currentThread = thread;
    conversation = [...thread.messages];
    setHistoryView(false);
    renderConversation();
  });

  suggestions.addEventListener('click', (event) => {
    const button = event.target.closest('[data-prompt]');
    if (!button || busy) return;
    input.value = button.dataset.prompt;
    resizeComposer();
    form.requestSubmit();
  });

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const question = input.value.trim();
    if (busy || question.length < 2) return;
    if (conversation.length >= 11) {
      addMessage('This chat has reached its limit. Please continue with the report form or start a new chat.', 'assistant', true);
      return;
    }

    conversation.push({ role: 'user', content: question });
    const userMessage = addMessage(question, 'user');
    input.value = '';
    resizeComposer();
    busy = true;
    sendButton.disabled = true;
    try {
      const response = await fetch('/api/public-report-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ messages: conversation })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to continue the chat.');
      if (typeof data.reply !== 'string' || !data.reply.trim()) throw new Error('The assistant returned an empty reply.');
      if (!['help', 'report'].includes(data.intent)) throw new Error('The assistant returned an invalid response.');
      conversation.push({ role: 'assistant', content: data.reply });
      addMessage(data.reply);
      selectedCategory = data.intent === 'report' ? data.draft?.category || '' : '';
      currentThread.messages = conversation;
      currentThread.intent = data.intent;
      currentThread.category = selectedCategory;
      currentThread.draft = data.intent === 'report' ? data.draft : null;
      if (selectedCategory) equipmentLabel.textContent = getAssetLabel(selectedCategory);
      updateReview(data.intent === 'report' ? data.draft : null);
      input.placeholder = data.intent === 'report'
        ? 'Add issue details…'
        : 'Type a message…';
      suggestions.hidden = true;
      saveHistory();
      resizeComposer();
    } catch (error) {
      conversation.pop();
      userMessage.remove();
      input.value = question;
      resizeComposer();
      addMessage(error.message || 'Unable to continue the chat. Please try again.', 'assistant', true);
    } finally {
      busy = false;
      sendButton.disabled = false;
      input.focus({ preventScroll: true });
      requestAnimationFrame(syncKeyboardViewport);
    }
  });

  const continueToAuth = async (destination) => {
    const reviewedDraft = {
      category: selectedCategory,
      equipmentId: reviewId.value.trim(),
      location: reviewLocation.value.trim(),
      description: reviewDescription.value.trim()
    };
    if (
      !categories[reviewedDraft.category] ||
      reviewedDraft.equipmentId.length < 2 ||
      reviewedDraft.description.length < 8 ||
      (reviewedDraft.category === 'laboratory_facility' && !reviewedDraft.location)
    ) {
      addMessage('Complete the equipment ID, description, and any required room/location before continuing.', 'assistant', true);
      return;
    }

    try {
      localStorage.setItem('comlab-public-report-draft', JSON.stringify(reviewedDraft));
    } catch (error) {
      addMessage('Your browser could not save the draft. Please enable local storage and try again.', 'assistant', true);
      return;
    }

    const button = destination === 'register' ? registerButton : signInButton;
    signInButton.disabled = true;
    registerButton.disabled = true;
    try {
      const response = await fetch('/api/public-report-chat/continue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ draft: reviewedDraft })
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Unable to prepare sign-in.');
      const nextLocation = data[destination] || data.redirect || button.dataset.href;
      if (!nextLocation) throw new Error('Unable to prepare the sign-in page. Please try again.');
      window.location.assign(nextLocation);
    } catch (error) {
      signInButton.disabled = false;
      registerButton.disabled = false;
      addMessage(error.message || 'Unable to continue to sign in. Please try again.', 'assistant', true);
    }
  };

  signInButton.addEventListener('click', () => continueToAuth('login'));
  registerButton.addEventListener('click', () => continueToAuth('register'));
  [reviewId, reviewLocation, reviewDescription].forEach((field) => {
    field.addEventListener('input', () => {
      if (!currentThread.draft) return;
      currentThread.draft = {
        ...currentThread.draft,
        equipmentId: reviewId.value,
        location: reviewLocation.value,
        description: reviewDescription.value
      };
      saveHistory();
    });
  });
  input.addEventListener('input', resizeComposer);
  input.addEventListener('keydown', (event) => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    if (!busy && input.value.trim()) form.requestSubmit();
  });
  resizeComposer();
  if (visualViewport) {
    visualViewport.addEventListener('resize', syncKeyboardViewport);
    visualViewport.addEventListener('scroll', syncKeyboardViewport);
  }
  input.addEventListener('focus', () => requestAnimationFrame(syncKeyboardViewport));
  input.addEventListener('blur', () => window.setTimeout(syncKeyboardViewport, 80));
  closeButton.addEventListener('click', () => {
    root.classList.remove('is-keyboard-open');
    root.style.removeProperty('--public-report-chat-viewport-top');
    root.style.removeProperty('--public-report-chat-viewport-height');
  });
  window.addEventListener('resize', syncKeyboardViewport);
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !panel.hidden) closeButton.click();
  });
})();
