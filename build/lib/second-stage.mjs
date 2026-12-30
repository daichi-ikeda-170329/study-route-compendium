/**
 * 大学別ページの「個別試験（二次）の<科目>」の行の文。書き方の理由は build/generate-universities.mjs の
 * secondStageRows の説明にある。学部別の表と矛盾しないことは test/uni-pages.test.mjs が見る。
 */

/** 出典のある学部・方式の表で、その科目が個別試験（共通テスト以外）に挙がっているか */
const SECOND_STAGE_RE = { japanese: /国語|国[・、）]/, science: /理科|理[・、）\d]|物理|化学|生物|地学/, social: /地歴|公民|社会|日本史|世界史|地理/ };
export function listedInSecondStage(source, dir) {
  return (source?.faculties || []).some(f => !/共通テスト利用/.test(f.method || '')
    && String(f.subjects || '').split('／').some(s => !/^\s*共通テスト/.test(s) && SECOND_STAGE_RE[dir].test(s)));
}

export function secondStageText(dir, u, { ok, some }, source) {
  // 科目名を入れる（国語と社会の両方がこの文になる大学で、同じ文が 1 ページに 2 回出ないように）
  const VARIES = `${{ japanese: '国語', science: '理科', social: '社会' }[dir]}が課されるかどうかは、学部・入試方式で変わります。`;
  const on = dir === 'japanese' ? u.g : dir === 'science' ? u.need : u.n2;
  if (!on) return listedInSecondStage(source, dir) ? VARIES : '課されません。';
  if (dir === 'japanese' && u.g === 2) return VARIES;
  const lead = dir !== 'science' && u.ri === 0 ? '文系学部で' : '';
  const tail = dir !== 'science' && u.ri === 1 ? '理系学部でも課されます。' : '';
  if (dir === 'social') return `${lead}${u.n2}科目が課されます。${tail}`;
  if (!ok.length) return some.length ? `${some.join('・')}が、学部・入試方式によって課されます。${tail}` : VARIES;
  // 理科は選択制なので「が課されます」と書くと全分野が必須に読める
  return `${lead}${ok.join('・')}${dir === 'science' ? 'から出題されます' : 'が課されます'}${some.length ? `（${some.join('・')}は学部・入試方式による）` : ''}。${tail}`;
}
