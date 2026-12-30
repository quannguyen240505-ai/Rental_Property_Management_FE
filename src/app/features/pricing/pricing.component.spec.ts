import { signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { of, Subject, throwError } from 'rxjs';
import { AuthService } from '../../core/auth/auth.service';
import { PropertyService } from '../properties/property.service';
import { PricingComponent } from './pricing.component';
import { PricingPolicy, PricingResponse } from './pricing.model';
import { PricingService } from './pricing.service';
const property = {id:'p1', name:'QA Property', address:'QA',description:null,contactPhone:null,createdAt:'',updatedAt:''};
const policy: PricingPolicy = {policyId:'v1',version:1,effectiveFrom:'2026-12-01',effectiveTo:null,changeReason:null,items:[{chargeCode:'ELECTRICITY',lineType:'ELECTRICITY',description:'Electricity',unit:'KWH',unitPrice:3500},{chargeCode:'PARKING',lineType:'SERVICE_FEE',description:'Parking',unit:'ROOM_MONTH',unitPrice:0}]};
const response = (policies: PricingPolicy[] = [policy]): PricingResponse => ({propertyId:'p1',currency:'VND',policies});

describe('PricingComponent', () => {
  let fixture: ComponentFixture<PricingComponent>;
  const role = signal('OWNER');
  const api = {list:vi.fn(),publish:vi.fn()};
  const properties = {list:vi.fn()};
  beforeEach(() => {
    vi.resetAllMocks(); vi.setSystemTime(new Date('2026-12-08T07:00:00Z')); role.set('OWNER');
    properties.list.mockReturnValue(of([property]));
    api.list.mockReturnValue(of(response()));
    api.publish.mockReturnValue(of({...policy,version:2,policyId:'v2',effectiveFrom:'2027-01-01'}));
    TestBed.configureTestingModule({imports:[PricingComponent],providers:[{provide:AuthService,useValue:{role}},{provide:PropertyService,useValue:properties},{provide:PricingService,useValue:api}]});
  });
  afterEach(() => {TestBed.resetTestingModule(); vi.useRealTimers();});
  function create() {fixture=TestBed.createComponent(PricingComponent); fixture.detectChanges(); return fixture.componentInstance;}
  function selected() {const c=create(); c.selectProperty('p1'); return c;}
  it('loads scoped properties and queries only the selected property',()=>{
    const c=create(); expect(c.properties()).toEqual([property]); expect(api.list).not.toHaveBeenCalled();
    c.selectProperty('unassigned'); expect(api.list).not.toHaveBeenCalled();
    c.selectProperty('p1'); expect(api.list).toHaveBeenCalledWith('p1',c.from(),c.to()); expect(c.policies()).toEqual([policy]);
  });
  it('invalidates old history when range changes and rejects invalid ranges',()=>{
    const c=selected(); c.changeRange('from','2027-01-01'); c.changeRange('to','2027-01-01'); c.load();
    expect(c.loaded()).toBe(false); expect(c.policies()).toEqual([]); expect(c.error()).not.toBe(''); expect(api.list).toHaveBeenCalledTimes(1);
  });
  it('handles empty history without synthesizing prices',()=>{api.list.mockReturnValue(of(response([])));const c=selected();expect(c.loaded()).toBe(true);expect(c.policies()).toEqual([]);});
  it('prevents STAFF from opening or submitting an editor',()=>{role.set('STAFF');const c=selected();fixture.detectChanges();expect(fixture.nativeElement.querySelector('#pricing-new')).toBeNull();c.startNew();c.publish();expect(c.editor()).toBe(false);expect(api.publish).not.toHaveBeenCalled();expect(api.list).toHaveBeenCalledTimes(1);});
  it('copies latest version from complete history, without mutating original',()=>{
    const c=selected();const later={...policy,version:3,policyId:'v3',effectiveFrom:'2027-02-01'};api.list.mockReturnValue(of(response([later,policy])));c.startNew();
    expect(api.list).toHaveBeenLastCalledWith('p1','1000-01-01','9999-12-31');expect(c.sourceVersion()).toBe(3);expect(c.draft()[1].unitPrice).toBe('0');c.editItem(0,'unitPrice','4500');expect(policy.items[0].unitPrice).toBe(3500);expect(c.confirmed()).toBe(false);
  });
  it('starts a first setup with a blank row and the internet waste default',()=>{const c=selected();api.list.mockReturnValue(of(response([])));c.startNew();expect(c.sourceVersion()).toBeNull();expect(c.draft()[0].unitPrice).toBe('');expect(c.draft()[1]).toMatchObject({chargeCode:'INTERNET_WASTE',unit:'PERSON_MONTH',unitPrice:'50000'});});
  it('does not copy prices outside safe integer range',()=>{const c=selected();api.list.mockReturnValue(of(response([{...policy,items:[{...policy.items[0],unitPrice:9007199254740992}]}])));c.startNew();expect(c.editor()).toBe(false);expect(c.error()).not.toBe('');});
  it('blocks incomplete data and requires explicit confirmation',()=>{const c=selected();c.startNew();c.setChangeReason('New price');c.editItem(0,'unitPrice','');c.confirmed.set(true);c.publish();expect(api.publish).not.toHaveBeenCalled();c.editItem(0,'unitPrice','4000');c.publish();expect(api.publish).not.toHaveBeenCalled();});
  it('publishes full version and refreshes history after success',()=>{const c=selected();c.startNew();c.setChangeReason('New price');c.setEffectiveFrom('2027-01-01');c.editItem(0,'unitPrice','4000');c.confirmed.set(true);c.publish();expect(api.publish).toHaveBeenCalledWith('p1',{effectiveFrom:'2027-01-01',changeReason:'New price',items:[{...policy.items[0],unitPrice:4000},policy.items[1]]});expect(c.editor()).toBe(false);expect(c.notice()).toContain('V2');expect(api.list).toHaveBeenLastCalledWith('p1','2027-01-01','2027-02-01');});
  it('preserves draft on conflict without reporting success',()=>{const c=selected();c.startNew();c.setChangeReason('New price');c.confirmed.set(true);api.publish.mockReturnValue(throwError(()=>({status:409})));c.publish();expect(c.editor()).toBe(true);expect(c.draft().length).toBe(2);expect(c.formError()).not.toBe('');expect(c.notice()).toBe('');});
  it('blocks duplicate publication and changes while saving',()=>{const c=selected();c.startNew();c.setChangeReason('New price');c.confirmed.set(true);const pending=new Subject<PricingPolicy>();api.publish.mockReturnValue(pending);c.publish();c.publish();c.closeEditor();c.selectProperty('');expect(api.publish).toHaveBeenCalledTimes(1);expect(c.editor()).toBe(true);expect(c.propertyId()).toBe('p1');pending.error({status:409});expect(c.saving()).toBe(false);});
  it('uses Vietnamese dates and removes technical requirement labels',()=>{
    const c=selected();
    c.changeRange('from','2026-12-01'); c.changeRange('to','2027-02-01'); c.load();
    fixture.detectChanges();
    const root: HTMLElement=fixture.nativeElement;
    expect(root.querySelector<HTMLInputElement>('#price-from')?.value).toBe('01/12/2026');
    expect(root.querySelector<HTMLInputElement>('#price-to')?.value).toBe('01/02/2027');
    expect(root.querySelector('.version')?.textContent).toContain('01/12/2026');
    expect(root.textContent).not.toContain('FR-06');
  });
  it('converts Vietnamese filter input to ISO API dates',()=>{
    const c=selected(); fixture.detectChanges();
    const root: HTMLElement=fixture.nativeElement;
    const from=root.querySelector<HTMLInputElement>('#price-from')!;
    const to=root.querySelector<HTMLInputElement>('#price-to')!;
    from.value='01/12/2026'; from.dispatchEvent(new Event('input'));
    to.value='01/02/2027'; to.dispatchEvent(new Event('input'));
    c.load(); fixture.detectChanges();
    expect(api.list).toHaveBeenLastCalledWith('p1','2026-12-01','2027-02-01');
    expect(from.value).toBe('01/12/2026');
  });
  it('rejects invalid Vietnamese dates without issuing a lookup',()=>{
    const c=selected(); fixture.detectChanges();
    const root: HTMLElement=fixture.nativeElement;
    const from=root.querySelector<HTMLInputElement>('#price-from')!;
    from.value='31/02/2027'; from.dispatchEvent(new Event('input'));
    c.load(); fixture.detectChanges();
    expect(api.list).toHaveBeenCalledTimes(1);
    expect(c.error()).not.toBe('');
    expect(from.value).toBe('31/02/2027');
  });
  it('converts the effective-date field to ISO without changing the write contract',()=>{
    const c=selected(); c.startNew();c.setChangeReason('New price'); fixture.detectChanges();
    const root: HTMLElement=fixture.nativeElement;
    const input=root.querySelector<HTMLInputElement>('#effective-from')!;
    input.value='01/02/2027'; input.dispatchEvent(new Event('input'));
    c.confirmed.set(true); c.publish();
    expect(api.publish).toHaveBeenCalledWith('p1',{effectiveFrom:'2027-02-01',changeReason:'New price',items:policy.items});
  });
  it('handles failed history lookup without enabling a fabricated draft',()=>{const c=selected();api.list.mockReturnValue(throwError(()=>({status:403})));c.startNew();expect(c.editor()).toBe(false);expect(c.error()).not.toBe('');});

  it('renders the correct dropdown values for copied pricing items', async () => {
    const c = selected();

    const items: PricingPolicy['items'] = [
      {chargeCode:'CLEANING',lineType:'SERVICE_FEE',description:'Cleaning',unit:'ROOM_MONTH',unitPrice:500000},
      {chargeCode:'ELECTRICITY',lineType:'ELECTRICITY',description:'Electricity',unit:'KWH',unitPrice:3000},
      {chargeCode:'INTERNET',lineType:'SERVICE_FEE',description:'Internet',unit:'ROOM_MONTH',unitPrice:10000},
      {chargeCode:'PARKING',lineType:'OTHER',description:'Parking',unit:'ROOM_MONTH',unitPrice:0},
      {chargeCode:'WATER',lineType:'WATER',description:'Water',unit:'M3',unitPrice:15000},
    ];

    api.list.mockReturnValue(of(response([{...policy,items}])));
    c.startNew();

    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const root: HTMLElement = fixture.nativeElement;

    items.forEach((item,i) => {
      const select = root.querySelector<HTMLSelectElement>('#type-'+i)!;
      expect(select.value).toBe(item.lineType);
      expect(c.draft()[i].lineType).toBe(item.lineType);
    });
  });

  it('renders a newly added charge as service fee', async () => {
    const c = selected();
    c.startNew();
    c.addItem();

    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const root: HTMLElement = fixture.nativeElement;
    expect(root.querySelector<HTMLSelectElement>('#type-2')?.value)
      .toBe('SERVICE_FEE');
  });

  it('keeps dropdown and draft synchronized after changing and removing rows', async () => {
    const c = selected();
    c.startNew();

    fixture.detectChanges();
    await fixture.whenStable();

    const root: HTMLElement = fixture.nativeElement;
    const select = root.querySelector<HTMLSelectElement>('#type-0')!;

    select.value = 'WATER';
    select.dispatchEvent(new Event('change',{bubbles:true}));

    fixture.detectChanges();
    await fixture.whenStable();

    expect(c.draft()[0].lineType).toBe('WATER');
    expect(c.draft()[0].chargeCode).toBe('WATER');

    c.removeItem(0);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(root.querySelector<HTMLSelectElement>('#type-0')?.value)
      .toBe('SERVICE_FEE');
    expect(c.draft()[0].chargeCode).toBe('PARKING');
  });

  it.each([
    ['price-from', 'from'], ['price-to', 'to'], ['effective-from', 'effective'],
  ] as const)('masks digits in %s and preserves ISO state', (id, field) => {
    const c = selected();
    if (field === 'effective') c.startNew();
    fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const input = root.querySelector<HTMLInputElement>('#' + id)!;
    input.value = '15'; input.dispatchEvent(new Event('input'));
    expect(input.value).toBe('15/');
    input.value = '15032027'; input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(input.value).toBe('15/03/2027');
    expect(field === 'from' ? c.from() : field === 'to' ? c.to() : c.effectiveFrom()).toBe('2027-03-15');
  });
  it('uses native calendar choices for both filters and the effective date', () => {
    const c = selected(); fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const choose = (id: string, value: string, display: string) => {
      const picker = root.querySelector<HTMLInputElement>('#' + id + '-native')!;
      picker.value = value; picker.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(root.querySelector<HTMLInputElement>('#' + id)?.value).toBe(display);
    };
    choose('price-from','2026-12-01','01/12/2026');
    choose('price-to','2027-03-01','01/03/2027');
    c.load(); expect(api.list).toHaveBeenLastCalledWith('p1','2026-12-01','2027-03-01');
    c.startNew(); c.setChangeReason('New price'); fixture.detectChanges();
    choose('effective-from','2027-03-01','01/03/2027');
    c.confirmed.set(true); c.publish();
    expect(api.publish).toHaveBeenCalledWith('p1',{effectiveFrom:'2027-03-01',changeReason:'New price',items:policy.items});
  });
  it('opens the native picker from the calendar button', () => {
    selected(); fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const picker = root.querySelector<HTMLInputElement>('#price-from-native')!;
    const show = vi.fn();
    Object.defineProperty(picker,'showPicker',{configurable:true,value:show});
    root.querySelector<HTMLButtonElement>('#price-from-calendar')!.click();
    expect(show).toHaveBeenCalledTimes(1);
  });
  it('rejects invalid masked filter dates and accepts a valid mid-month effective date', () => {
    const c = selected(); fixture.detectChanges();
    const root: HTMLElement = fixture.nativeElement;
    const from = root.querySelector<HTMLInputElement>('#price-from')!;
    from.value = '31022027'; from.dispatchEvent(new Event('input'));
    c.load(); expect(api.list).toHaveBeenCalledTimes(1); expect(c.error()).not.toBe('');
    c.startNew(); fixture.detectChanges();
    const effective = root.querySelector<HTMLInputElement>('#effective-from')!;
    effective.value = '15032027'; effective.dispatchEvent(new Event('input'));
    c.setChangeReason('New price'); c.confirmed.set(true); c.publish();
    expect(api.publish).toHaveBeenCalledWith('p1',{effectiveFrom:'2027-03-15',changeReason:'New price',items:policy.items});
  });
  it('copies person-based fees unchanged and renders the reason history', async () => {
    const fee: PricingPolicy['items'][number] = {chargeCode:'INTERNET_WASTE',lineType:'SERVICE_FEE',description:'Internet and waste',unit:'PERSON_MONTH',unitPrice:65000};
    const latest = {...policy,changeReason:'Previous update',items:[fee]};
    api.list.mockReturnValue(of(response([latest])));
    const c=selected(); c.startNew(); fixture.detectChanges(); await fixture.whenStable(); fixture.detectChanges();
    const root: HTMLElement=fixture.nativeElement;
    expect(root.querySelector('.pricing-reason')?.textContent).toContain('Previous update');
    expect(root.querySelector<HTMLSelectElement>('#unit-0')?.value).toBe('PERSON_MONTH');
    expect(c.draft()[0].unit).toBe('PERSON_MONTH');
    c.setEffectiveFrom('2027-03-15'); c.setChangeReason('Next update'); c.confirmed.set(true); c.publish();
    expect(api.publish).toHaveBeenCalledWith('p1',{effectiveFrom:'2027-03-15',changeReason:'Next update',items:[fee]});
  });
  it('requires reason before publishing and invalidates confirmation on editing it', () => {
    const c=selected(); c.startNew(); c.confirmed.set(true); c.publish();
    expect(api.publish).not.toHaveBeenCalled(); expect(c.formError()).not.toBe('');
    c.setChangeReason('New price'); expect(c.confirmed()).toBe(false);
  });
  it('publishes the owner-selected initial internet rate without requiring a reason', () => {
    api.list.mockReturnValue(of(response([])));
    const c=selected(); c.startNew(); c.removeItem(0);
    c.editItem(0,'unitPrice','60000'); c.confirmed.set(true); c.publish();
    expect(api.publish).toHaveBeenCalledWith('p1',{effectiveFrom:'2026-12-01',items:[{chargeCode:'INTERNET_WASTE',lineType:'SERVICE_FEE',description:'Internet và rác',unit:'PERSON_MONTH',unitPrice:60000}]});
  });
  it('keeps parking price read-only when zero', () => {
    const c=selected(); c.startNew(); fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector<HTMLInputElement>('#price-1')?.readOnly).toBe(true);
  });
});
