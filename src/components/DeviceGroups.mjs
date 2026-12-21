// Keep pagination and totals independent for each physical device category.
export async function loadDeviceGroups(groups, filters, options, request) {
  const outcomes = await Promise.allSettled(groups.map(async (group) => {
    const currentPage = group.type === options.groupType ? options.page : options.resetPages ? 1 : group.page;
    const params = { ...filters, deviceType: group.type, page: currentPage || 1, pageSize: options.pageSize };
    let response = await request(params);
    if (response.code !== 2000) throw new Error(response.message);
    // Removing devices can shrink the last page during a refresh.
    const lastPage = Math.max(1, Math.ceil(response.data.totalElements / params.pageSize));
    if (params.page > lastPage) {
      response = await request({ ...params, page: lastPage });
      if (response.code !== 2000) throw new Error(response.message);
    }
    return { type: group.type, content: response.data.content, total: response.data.totalElements,
      page: response.data.number + 1 };
  }));
  const loaded = [];
  const failedTypes = [];
  outcomes.forEach((outcome, index) => {
    if (outcome.status === 'fulfilled') loaded.push(outcome.value);
    else failedTypes.push(groups[index].type);
  });
  return { loaded, failedTypes };
}
