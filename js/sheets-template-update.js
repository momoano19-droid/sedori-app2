'use strict';

window.sedoriTemplateUpdate = (() => {
  const key = 'sedori_distribution_template_version';
  const migrations = [
    {
      version: 1,
      requests: () => [{
        updateSpreadsheetProperties: {properties: {timeZone:'Asia/Tokyo'}, fields:'timeZone'}
      }]
    }
  ];
  const summaryHeaders = ['販売月','売上','販売分の仕入値','販売手数料','送料','取込梱包費','商品利益','追加の月別経費','経費控除後利益'];
  const detailHeaders = ['仕入日','仕入方法','カテゴリ','取引状況','メモ','取込梱包費','商品利益'];
  const matches = (actual,expected,offset=0) => expected.every((label,index) => actual?.[offset+index] === label);

  async function apply(api, core) {
    const markers = await api.templateVersions(key);
    if (markers.length > 1) throw Error('配布用管理表の更新履歴が重複しています。');
    const marker = markers[0];
    const version = marker ? Number(marker.metadataValue) : 0;
    if (!Number.isSafeInteger(version) || version < 0) throw Error('配布用管理表の更新履歴を確認してください。');
    const pending = migrations.filter(migration => migration.version > version);
    if (!pending.length) return 0;

    const tabs = await api.allTabs();
    if (!tabs.some(tab => tab.title === '月次集計') || !tabs.some(tab => tab.title === '仕入日不明')) return 0;
    const [[summary],[detail]] = await Promise.all([
      api.tabValues('月次集計','A7:I7'),api.tabValues('仕入日不明','A3:V3')
    ]);
    if (!matches(summary,summaryHeaders) || !core.sheetLayout(detail || []) || !matches(detail,detailHeaders,15)) return 0;

    const requests = pending.flatMap(migration => migration.requests());
    const metadataValue = String(pending.at(-1).version);
    if (marker) {
      requests.push({updateDeveloperMetadata:{
        dataFilters:[{developerMetadataLookup:{metadataId:marker.metadataId}}],
        developerMetadata:{metadataValue},fields:'metadataValue'
      }});
    } else {
      // A stable ID makes a competing first update fail atomically instead of creating two markers.
      requests.push({createDeveloperMetadata:{developerMetadata:{
        metadataId:1864032401,metadataKey:key,metadataValue,location:{spreadsheet:true},visibility:'DOCUMENT'
      }}});
    }
    await api.batchTemplateUpdate(requests);
    return pending.length;
  }

  return {apply};
})();
