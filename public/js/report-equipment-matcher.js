(() => {
  const normalizeToken = (value) => {
    const token = String(value || '').toLocaleLowerCase();
    if (/^\d+$/.test(token)) return token.replace(/^0+(?=\d)/, '');
    return token;
  };

  const tokenize = (value) => String(value || '')
    .toLocaleLowerCase()
    .match(/[a-z]+|\d+/g)
    ?.map(normalizeToken)
    .filter(Boolean) || [];

  const search = (equipment, query, context = '') => {
    const queryTokens = [...new Set(tokenize(query))];
    if (!queryTokens.length) return { matches: [], exactMatches: [] };

    const results = equipment.map((item) => {
      const fields = [
        item.equipmentId,
        item.name,
        item.category,
        item.serialNumber,
        item.setId,
        item.laboratoryRoom,
        item.location
      ];
      const tokens = fields.flatMap(tokenize);
      const matchedTokens = queryTokens.filter((token) =>
        tokens.some((candidate) => candidate === token || candidate.startsWith(token))
      );
      const exactMatches = queryTokens.every((token) => tokens.includes(token));
      const contextTokens = [...new Set(tokenize(context))];
      const contextFields = [item.laboratoryRoom, item.location, item.setId].flatMap(tokenize);
      const contextScore = contextTokens.filter((token) => contextFields.includes(token)).length;
      const score = matchedTokens.length * 10 +
        contextScore * 2 +
        (tokenize(item.equipmentId).join(' ') === queryTokens.join(' ') ? 100 : 0) +
        (tokenize(item.serialNumber).join(' ') === queryTokens.join(' ') ? 80 : 0) +
        (tokenize(item.name).join(' ') === queryTokens.join(' ') ? 60 : 0);
      return { item, exactMatches, contextScore, score };
    }).filter((result) => result.score > 0);

    results.sort((left, right) => right.score - left.score);
    const exactResults = results.filter(({ exactMatches }) => exactMatches);
    const contextDisambiguated = exactResults.length > 1 &&
      exactResults[0].contextScore > exactResults[1].contextScore &&
      exactResults[0].contextScore > 0
      ? exactResults[0].item
      : null;
    return {
      matches: results.map(({ item }) => item),
      exactMatches: exactResults.map(({ item }) => item),
      uniqueMatch: exactResults.length === 1 ? exactResults[0].item : contextDisambiguated
    };
  };

  window.ComlabEquipmentMatcher = { search };
})();
