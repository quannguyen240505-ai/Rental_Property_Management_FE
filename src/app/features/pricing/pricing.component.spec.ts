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
const policy: PricingPolicy = {policyId:'v1',version:1,effectiveFrom:'2026-12-01',effectiveTo:null,items:[{chargeCode:'ELECTRICITY',lineType:'ELECTRICITY',description:'Electricity',unit:'KWH',unitPrice:3500},{chargeCode:'PARKING',lineType:'SERVICE_FEE',description:'Parking',unit:'ROOM_MONTH',unitPrice:0}]};
const response = (policies: PricingPolicy[] = [policy]): PricingResponse => ({propertyId:'p1',currency:'VND',policies});

describe('PricingComponent', () => {
  let fixture: ComponentFixture<PricingComponent>;
  const role = signal('OWNER');
  const api = {list:vi.fn(),publish:vi.fn()};
  const properties = {list:vi.fn()};
  beforeEach(() => {
    vi.resetAllMocks(); role.set('OWNER');
    properties.list.mockReturnValue(of([property]));
    api.list.mockReturnValue(of(response()));
    api.publish.mockReturnValue(of({...policy,version:2,policyId:'v2',effectiveFrom:'2027-01-01'}));
    TestBed.configureTestingModule({imports:[PricingComponent],providers:[{provide:AuthService,useValue:{role}},{provide:PropertyService,useValue:properties},{provide:PricingService,useValue:api}]});
  });
  afterEach(() => TestBed.resetTestingModule());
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
  it('starts a blank form for a property without any version',()=>{const c=selected();api.list.mockReturnValue(of(response([])));c.startNew();expect(c.sourceVersion()).toBeNull();expect(c.draft()[0].unitPrice).toBe('');});
  it('does not copy prices outside safe integer range',()=>{const c=selected();api.list.mockReturnValue(of(response([{...policy,items:[{...policy.items[0],unitPrice:9007199254740992}]}])));c.startNew();expect(c.editor()).toBe(false);expect(c.error()).not.toBe('');});
  it('blocks incomplete data and requires explicit confirmation',()=>{const c=selected();c.startNew();c.editItem(0,'unitPrice','');c.confirmed.set(true);c.publish();expect(api.publish).not.toHaveBeenCalled();c.editItem(0,'unitPrice','4000');c.publish();expect(api.publish).not.toHaveBeenCalled();});
  it('publishes full version and refreshes history after success',()=>{const c=selected();c.startNew();c.setEffectiveFrom('2027-01-01');c.editItem(0,'unitPrice','4000');c.confirmed.set(true);c.publish();expect(api.publish).toHaveBeenCalledWith('p1',{effectiveFrom:'2027-01-01',items:[{...policy.items[0],unitPrice:4000},policy.items[1]]});expect(c.editor()).toBe(false);expect(c.notice()).toContain('V2');expect(api.list).toHaveBeenLastCalledWith('p1','2027-01-01','2027-02-01');});
  it('preserves draft on conflict without reporting success',()=>{const c=selected();c.startNew();c.confirmed.set(true);api.publish.mockReturnValue(throwError(()=>({status:409})));c.publish();expect(c.editor()).toBe(true);expect(c.draft().length).toBe(2);expect(c.formError()).not.toBe('');expect(c.notice()).toBe('');});
  it('blocks duplicate publication and changes while saving',()=>{const c=selected();c.startNew();c.confirmed.set(true);const pending=new Subject<PricingPolicy>();api.publish.mockReturnValue(pending);c.publish();c.publish();c.closeEditor();c.selectProperty('');expect(api.publish).toHaveBeenCalledTimes(1);expect(c.editor()).toBe(true);expect(c.propertyId()).toBe('p1');pending.error({status:409});expect(c.saving()).toBe(false);});
  it('handles failed history lookup without enabling a fabricated draft',()=>{const c=selected();api.list.mockReturnValue(throwError(()=>({status:403})));c.startNew();expect(c.editor()).toBe(false);expect(c.error()).not.toBe('');});
});
